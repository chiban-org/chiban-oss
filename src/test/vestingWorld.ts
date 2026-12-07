import { and, desc, eq } from 'drizzle-orm'
import { expect } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { caseLinks, caseTransitions, clocks, configVersions, vestingRecords } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { assessFees } from '@/features/fees/assess'
import type { FeeStage } from '@/features/fees/feeSchema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StatePack } from '@/features/packs/schema'
import { linkVesting } from '@/features/vesting/records'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import {
  XX_LAPSE_RULE,
  XX_VESTED_REVIEW_RULE,
  XX_VESTING_KEYS,
  XX_VESTING_MOVES,
} from '@/test/packs/xx/vesting'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const VESTING_TYPE = 'XV'
export const VESTING_FEES = 'xx-vesting-fees'

const MOVE_FOR_EVENT: Record<string, string> = {
  [XX_VESTING_KEYS.planApproved]: XX_VESTING_MOVES.approvePlan,
  [XX_VESTING_KEYS.dormant]: XX_VESTING_MOVES.markDormant,
  [XX_VESTING_KEYS.agreementRecorded]: XX_VESTING_MOVES.recordAgreement,
}

const ref = (id: string): CaseRef => ({ kind: 'application', id })

export async function setupVestingWorld(db: Db, pack: StatePack) {
  const world: AppLifecycleWorld = await setupAppLifecycleWorld(db, pack)
  const classification = pack.manifest.classifications.find((c) => c.key === 'xx.building_permit')

  async function publishFeeSchedule(baseCents: number, day: string, effectiveOn?: string) {
    const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
    const body = {
      key: VESTING_FEES,
      lines: [
        {
          code: 'base',
          label: 'Base fee',
          due: 'at_intake',
          expr: { op: 'flat', cents: baseCents },
        },
      ],
    }
    const entries = { kind: 'fee_schedule', key: VESTING_FEES, body: JSON.stringify(body) }
    const published = await postAction(
      db,
      world.admin,
      publishAction,
      effectiveOn === undefined ? entries : { ...entries, effectiveOn },
      at(day),
    )
    expect(published).toMatchObject({ ok: true })
    const [row] = await db
      .select({ id: configVersions.id })
      .from(configVersions)
      .where(
        and(
          eq(configVersions.kind, 'fee_schedule'),
          eq(configVersions.key, VESTING_FEES),
          eq(configVersions.status, 'published'),
        ),
      )
    return row?.id ?? ''
  }

  await publishFeeSchedule(5000, '2027-01-05')
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    VESTING_TYPE,
    appTypeBody({
      key: VESTING_TYPE,
      prefix: VESTING_TYPE,
      classification: 'xx.building_permit',
      feeScheduleKey: VESTING_FEES,
      bindings: [
        ...(classification?.mandatoryRuleKeys ?? []),
        XX_LAPSE_RULE.key,
        XX_VESTED_REVIEW_RULE.key,
      ],
      workflow: { substeps: [], closesOn: 'issuance', reviewRequired: false },
    }),
  )

  async function publishReviewDays(value: number, day: string, effectiveOn: string) {
    const { publishAction } = await import('@/app/(staff)/staff/settings/actions')
    const key = XX_VESTING_KEYS.reviewDays
    const body = { ruleKey: key, adoptingAuthority: 'Select Board', adoptedOn: day, value }
    const published = await postAction(
      db,
      world.admin,
      publishAction,
      { kind: 'town_rule_setting', key, body: JSON.stringify(body), effectiveOn },
      at(day),
    )
    expect(published).toMatchObject({ ok: true })
  }

  async function complete(id: string, day: string) {
    const completed = await applicationMover(db, world).move(
      id,
      world.staff,
      { purpose: 'complete' },
      day,
    )
    expect(completed).toMatchObject({ ok: true })
  }

  async function draft(day: string): Promise<string> {
    const made = await makeApplication(db, world, {}, at(day), VESTING_TYPE)
    return made.applicationId
  }

  async function fileFirstPermit(day: string): Promise<string> {
    const id = await draft(day)
    await fileApplication(db, world, id, day)
    return id
  }

  async function fileLaterPermit(day: string, input: { seriesOf: string }): Promise<string> {
    const id = await draft(day)
    await db.transaction((tx) =>
      linkVesting(tx, {
        linkKind: XX_VESTING_KEYS.seriesOf,
        from: ref(input.seriesOf),
        to: ref(id),
        on: day as CivilDate,
      }),
    )
    await fileApplication(db, world, id, day)
    return id
  }

  async function moveEmitting(id: string, event: string, day: string) {
    const transition = MOVE_FOR_EVENT[event]
    if (transition === undefined)
      throw new AppError(ErrorIds.DB_INVARIANT, `no move emits ${event}`)
    const moved = await submitPanelForm(
      db,
      world.staff,
      ref(id),
      transition,
      { acted_on: day },
      at(day),
    )
    expect(moved).toMatchObject({ ok: true })
  }

  async function lastMoveOf(id: string) {
    const [row] = await db
      .select()
      .from(caseTransitions)
      .where(eq(caseTransitions.caseId, id))
      .orderBy(desc(caseTransitions.seq))
      .limit(1)
    return row
  }

  async function decide(id: string, day: string) {
    const mover = applicationMover(db, world)
    await complete(id, day)
    const decided = await mover.move(
      id,
      world.staff,
      { purpose: 'decide', outcome: 'approved' },
      day,
    )
    expect(decided).toMatchObject({ ok: true })
    return await lastMoveOf(id)
  }

  async function issue(id: string, day: string) {
    await decide(id, day)
    const issued = await applicationMover(db, world).move(
      id,
      world.staff,
      { purpose: 'issue' },
      day,
    )
    expect(issued).toMatchObject({ ok: true })
  }

  async function vestingOf(id: string) {
    return await db
      .select()
      .from(vestingRecords)
      .where(and(eq(vestingRecords.caseKind, 'application'), eq(vestingRecords.caseId, id)))
  }

  async function assessedTotal(id: string, stage: FeeStage, on: string): Promise<number> {
    const assessed = await db.transaction((tx) =>
      assessFees(tx, id, stage, world.staff, signal, undefined, on as CivilDate),
    )
    if (!assessed.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'assessment incomplete')
    return assessed.value.totalCents
  }

  async function linksTo(id: string) {
    return await db.select().from(caseLinks).where(eq(caseLinks.toId, id))
  }

  async function clocksOf(id: string, ruleKey: string) {
    return await db
      .select()
      .from(clocks)
      .where(and(clocksOfApplication(id), eq(clocks.ruleKey, ruleKey)))
  }

  return {
    world,
    publishFeeSchedule,
    publishReviewDays,
    complete,
    draft,
    fileFirstPermit,
    fileLaterPermit,
    moveEmitting,
    decide,
    issue,
    vestingOf,
    assessedTotal,
    linksTo,
    clocksOf,
    lastMoveOf,
  }
}
