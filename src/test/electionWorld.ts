import { and, desc, eq } from 'drizzle-orm'
import { expect } from 'vitest'
import type { Db } from '@/db/client'
import { configVersions, feeAssessments } from '@/db/schema'
import { resolveSettingVersion } from '@/features/config/resolveSetting'
import { recordCounterPayment } from '@/features/counter/counterPayment'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { StatePack } from '@/features/packs/schema'
import { at } from '@/test/applicationMoveWorld'
import { XX_ELECTION_MOVES } from '@/test/packs/xx/election'
import { XX_VESTING_KEYS } from '@/test/packs/xx/vesting'
import { submitPanelForm } from '@/test/panelForm'
import { setupVestingModesWorld } from '@/test/vestingModesWorld'
import { VESTING_FEES } from '@/test/vestingWorld'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const ref = (id: string): CaseRef => ({ kind: 'application', id })

function bothStages(cents: number) {
  return [
    { code: 'base', cents, due: 'at_intake' as const },
    { code: 'approval', cents, due: 'at_approval' as const },
  ]
}

export async function setupElectionWorld(db: Db, pack: StatePack) {
  const v = await setupVestingModesWorld(db, pack)
  const { world } = v
  const v1 = await v.publishFees(VESTING_FEES, bothStages(5000), '2027-01-06', '2027-01-06')

  async function publishFeeSchedule(input: { effectiveOn: string; baseCents: number }) {
    return await v.publishFees(
      VESTING_FEES,
      bothStages(input.baseCents),
      input.effectiveOn,
      input.effectiveOn,
    )
  }

  async function publishClockSetting(value: number, effectiveOn: string): Promise<string> {
    await v.publishReviewDays(value, effectiveOn, effectiveOn)
    const [row] = await db
      .select({ id: configVersions.id })
      .from(configVersions)
      .where(
        and(
          eq(configVersions.kind, 'town_rule_setting'),
          eq(configVersions.key, XX_VESTING_KEYS.reviewDays),
          eq(configVersions.status, 'published'),
        ),
      )
    return row?.id ?? ''
  }

  async function elect(id: string, day: string, choices: Record<string, string>) {
    return await submitPanelForm(
      db,
      world.staff,
      ref(id),
      XX_ELECTION_MOVES.elect,
      { elected_on: day, ...choices },
      at(day),
    )
  }

  async function amend(id: string, day: string) {
    await v.staffMove(id, XX_ELECTION_MOVES.amend, day)
  }

  async function assess(id: string, stage: 'at_intake' | 'at_approval', day: string) {
    return await v.assessedTotal(id, stage, day)
  }

  async function assessmentTotals(id: string): Promise<Record<string, number>> {
    const rows = await db
      .select()
      .from(feeAssessments)
      .where(eq(feeAssessments.applicationId, id))
      .orderBy(desc(feeAssessments.sequence))
    const totals: Record<string, number> = {}
    for (const row of rows) totals[row.stage] ??= row.totalCents
    return totals
  }

  async function payIntake(id: string, day: string) {
    const [latest] = await db
      .select()
      .from(feeAssessments)
      .where(and(eq(feeAssessments.applicationId, id), eq(feeAssessments.stage, 'at_intake')))
      .orderBy(desc(feeAssessments.sequence))
      .limit(1)
    const amountCents = latest?.totalCents ?? 0
    const allocation = {
      targetKind: 'fee_assessment_line' as const,
      applicationId: id,
      feeAssessmentId: latest?.id ?? '',
      stage: 'at_intake' as const,
      feeCode: 'base',
      amountCents,
    }
    const paid = await recordCounterPayment(
      db,
      world.staff,
      { method: 'cash', amountCents, payerName: 'Pat Owner', allocations: [allocation] },
      signal,
      at(day),
    )
    expect(paid).toMatchObject({ ok: true })
  }

  async function resolvedFeeSchedule(id: string, day: string): Promise<string | null> {
    const found = await resolveSettingVersion(
      db,
      ref(id),
      'fee_schedule',
      VESTING_FEES,
      day as CivilDate,
      signal,
    )
    return found?.id ?? null
  }

  async function startDecisionClock(id: string, day: string) {
    await v.complete(id, day)
  }

  async function reviewClockOf(id: string) {
    const [clock] = await v.clocksOf(id, XX_VESTING_KEYS.review)
    expect(clock).toBeDefined()
    return clock
  }

  return {
    ...v,
    v1,
    publishFeeSchedule,
    publishClockSetting,
    elect,
    amend,
    assess,
    assessmentTotals,
    resolvedFeeSchedule,
    payIntake,
    startDecisionClock,
    reviewClockOf,
  }
}
