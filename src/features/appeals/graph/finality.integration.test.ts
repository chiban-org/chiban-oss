import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { recordEvents } from '@/db/schema'
import { finality } from '@/features/appeals/finality'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb } from '@/test/db'
import { clocksOf, d, graphSteps, signal, useGraphWorld, zbaDecisionNode } from './graphWorld'

const g = useGraphWorld(makeTestDb)
const { add, added } = graphSteps(g)

function closeOn(on: string) {
  return g.handle.db.transaction((tx) => closeAppealPeriods(tx, d(on), signal))
}

describe('finality and the daily job', () => {
  it('within the window the decision is not final', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    const result = await finality(g.handle.db, applicationId, d('2027-05-01'), signal)
    expect(result).toMatchObject({ final: false, finalOn: null, appealPeriodEndsOn: '2027-05-17' })
  })

  it('after the window with no filing the decision is final from the vote date', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    await closeAppealPeriods(g.handle.db as never, d('2027-05-18'), signal)
    const result = await finality(g.handle.db, applicationId, d('2027-05-18'), signal)
    expect(result).toMatchObject({
      final: true,
      finalOn: '2027-04-15',
      appealPeriodEndsOn: '2027-05-17',
    })
  })

  it('an open rehearing motion keeps the decision from becoming final', async () => {
    const { applicationId, nodeId } = await zbaDecisionNode(g)
    await add(nodeId, 'rehearing_motion', '2027-05-10')
    await closeAppealPeriods(g.handle.db as never, d('2027-05-18'), signal)
    const result = await finality(g.handle.db, applicationId, d('2027-05-18'), signal)
    expect(result.final).toBe(false)
    expect(result.open.map((o) => o.kind)).toEqual(['rehearing_motion'])
  })

  it('appeal period with no filing ends and records appeal_period_expired once', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    await closeOn('2027-05-18')
    await closeOn('2027-05-19')
    const events = await g.handle.db
      .select()
      .from(recordEvents)
      .where(eq(recordEvents.applicationId, applicationId))
    expect(events.filter((e) => e.kind === 'appeal_period_expired')).toHaveLength(1)
  })

  it('approved variance becomes final and starts the exercise clock from the vote date', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    await closeOn('2027-05-18')
    expect(
      (await clocksOf(g, applicationId)).find((c) => c.ruleKey === 'nh.zba.exercise'),
    ).toMatchObject({
      startDate: '2027-04-15',
      currentDue: '2029-04-15',
    })
  })

  it('a replacement denial after a granted rehearing never becomes a final approval', async () => {
    const { applicationId, nodeId } = await zbaDecisionNode(g)
    const motion = await added(nodeId, 'rehearing_motion', '2027-05-10')
    const outcome = await added(motion, 'rehearing_outcome', '2027-05-20', { outcome: 'granted' })
    await added(outcome, 'appeals_decision', '2027-06-24', { outcome: 'denied' })
    await closeOn('2027-08-01')
    const result = await finality(g.handle.db, applicationId, d('2027-08-01'), signal)
    expect(result).toMatchObject({ final: true, finalOn: null })
    const rows = await clocksOf(g, applicationId)
    expect(rows.find((c) => c.ruleKey === 'nh.zba.exercise')).toBeUndefined()
  })

  it('a window still running on the job date is left alone', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    await closeOn('2027-05-17')
    const rows = await clocksOf(g, applicationId)
    expect(rows.find((c) => c.ruleKey === 'nh.appeal.zba_rehearing')?.status).toBe('running')
    expect(rows.find((c) => c.ruleKey === 'nh.zba.exercise')).toBeUndefined()
  })

  it('daily job twice in a day has one effect', async () => {
    const { applicationId } = await zbaDecisionNode(g)
    const first = await closeOn('2027-05-18')
    const second = await closeOn('2027-05-18')
    expect(first.closed).toEqual([applicationId])
    expect(second.closed).toEqual([])
  })
})
