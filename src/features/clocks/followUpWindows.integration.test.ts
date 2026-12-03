import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadApplicationAppeals } from '@/features/appeals/adminAppealsView'
import { applicationProjectFinality } from '@/features/appeals/projectFinality'
import { recordFollowUpFiling } from '@/features/followUps/filings'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import type { BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { filing, RECORD_NOW } from '@/test/followUpFilingFixtures'
import { decidedVariance, followUpClocks, setupFollowUpWorld } from '@/test/followUpFixtures'
import { XX_FOLLOW_UPS, XX_FOLLOW_UPS_WITHOUT_ROLES } from '@/test/packs/xx/followUps'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  ;({ handle, world } = await setupFollowUpWorld())
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function windowsOf(applicationId: string) {
  return (await loadApplicationAppeals(handle.db, world.staff, applicationId, signal))?.graph.map(
    (n) => n.window,
  )
}

async function finalityOf(applicationId: string) {
  return await applicationProjectFinality(handle.db, applicationId, signal)
}

describe('follow-ups and the appeal window', () => {
  it('follow-up clocks never change the decision appeal window or finality', async () => {
    const withFollowUps = await decidedVariance(XX_FOLLOW_UPS)
    const without = await decidedVariance(XX_FOLLOW_UPS_WITHOUT_ROLES)
    setActivePackForTest(XX_FOLLOW_UPS)
    const before = await windowsOf(withFollowUps)
    expect(before).toEqual([
      {
        label: 'Court appeal after the decision',
        dueText: 'May 17, 2027',
        consequence: 'The filing is late.',
      },
    ])
    expect(before).toEqual(await windowsOf(without))
    await runJob(handle.db, clocksDailyJob, { today: d('2027-06-10') }, signal)
    expect((await followUpClocks(withFollowUps)).map((c) => c.status)).toEqual(['overdue'])
    expect(await followUpClocks(without)).toEqual([])
    expect(await windowsOf(withFollowUps)).toEqual(before)
    expect(await finalityOf(withFollowUps)).toEqual(await finalityOf(without))
    const late = await recordFollowUpFiling(
      handle.db,
      world.staff,
      await filing(withFollowUps, 'restriction_certificate', '2027-06-09', 'Inst. 2027-1182'),
      signal,
      RECORD_NOW,
    )
    expect(late.ok && late.value.late).toBe(true)
    expect(await windowsOf(withFollowUps)).toEqual(before)
    expect(await finalityOf(withFollowUps)).toEqual(await finalityOf(without))
  })
})
