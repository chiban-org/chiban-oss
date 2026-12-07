import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import type { TestDb } from '@/test/db'
import { XX_BYLAW_KEY, XX_CURATIVE_LAPSE } from '@/test/packs/xx/townCase'
import {
  fileVariance,
  latestTownCase,
  postOpenTownCase,
  townCaseWorld,
  tw,
} from '@/test/townCaseWorld'
import type { CivilDate } from '@/types/civilDate'

const { openTownCaseAction } = await import('@/app/(staff)/staff/town-cases/actions')

townCaseWorld()

const db = (): TestDb['db'] => tw.handle.db
const signal = new AbortController().signal
const DUE = '2027-04-01'
const daily = () => runJob(db(), clocksDailyJob, { today: '2027-05-01' as CivilDate }, signal)

async function pastDueClock(owner: CaseRef, ruleKey: string, due = DUE): Promise<string> {
  const [row] = await db()
    .insert(clocks)
    .values({
      applicationId: owner.kind === 'application' ? owner.id : null,
      caseKind: owner.kind,
      caseId: owner.id,
      ruleKey,
      ruleVersion: 1,
      packVersion: 'test',
      startEvent: 'test_start',
      startDate: '2027-03-01',
      lengthValue: 31,
      lengthUnit: 'days',
      countingMethod: 'test',
      computedDue: due,
      currentDue: due,
      source: 'pack_rule',
    })
    .returning({ id: clocks.id })
  return row?.id ?? ''
}

async function statusOf(clockId: string): Promise<string | undefined> {
  const [row] = await db().select().from(clocks).where(eq(clocks.id, clockId))
  return row?.status
}

async function bylawCase(): Promise<CaseRef> {
  expect(await postOpenTownCase(openTownCaseAction, XX_BYLAW_KEY, '2027-03-01')).toMatchObject({
    ok: true,
  })
  return await latestTownCase()
}

describe('the daily job and clocks owned by cases other than applications', () => {
  it('marks an overdue town case clock overdue and finishes', async () => {
    const town = await bylawCase()
    const clock = await pastDueClock(town, XX_CURATIVE_LAPSE)
    expect(await daily()).toEqual({ ok: true, value: undefined })
    expect(await statusOf(clock)).toBe('overdue')
  })

  it('still marks the other clocks when one clock cannot be read', async () => {
    const broken = { kind: 'application' as const, id: await fileVariance('2027-03-01') }
    const sound = { kind: 'application' as const, id: await fileVariance('2027-03-01') }
    const bad = await pastDueClock(broken, 'xx.no_such_rule')
    const good = await pastDueClock(sound, XX_CURATIVE_LAPSE)
    const town = await pastDueClock(await bylawCase(), XX_CURATIVE_LAPSE)
    const outcome = await daily()
    expect(outcome.ok).toBe(false)
    expect([await statusOf(bad), await statusOf(good), await statusOf(town)]).toEqual([
      'running',
      'overdue',
      'overdue',
    ])
  })

  it('still marks the other clocks when an unreadable clock falls due soon', async () => {
    const broken = { kind: 'application' as const, id: await fileVariance('2027-03-01') }
    const sound = { kind: 'application' as const, id: await fileVariance('2027-03-01') }
    const soon = await pastDueClock(broken, 'xx.no_such_rule', '2027-05-03')
    const good = await pastDueClock(sound, XX_CURATIVE_LAPSE)
    const outcome = await daily()
    expect(outcome.ok).toBe(false)
    expect([await statusOf(soon), await statusOf(good)]).toEqual(['running', 'overdue'])
  })
})
