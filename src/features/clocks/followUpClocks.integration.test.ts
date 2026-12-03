import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recordDecision } from '@/features/decisions/recordDecision'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { BOARD_FIXTURE_NOW, type BoardWorld } from '@/test/boardFixtures'
import type { TestDb } from '@/test/db'
import { heldXxHearing, VOTES } from '@/test/deliveryFixtures'
import {
  decidedApp,
  finalAction,
  followUpClocks,
  issuedApp,
  moveTo,
  setupFollowUpWorld,
} from '@/test/followUpFixtures'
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

describe('follow-up clocks at final action', () => {
  it('an approved variance starts the certificate follow-up only', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    expect(
      (await followUpClocks(id)).map((c) => [c.ruleKey, c.startDate, c.currentDue, c.status]),
    ).toEqual([['xx.follow.certificate', '2027-05-03', '2027-06-02', 'running']])
  })

  it('a rezoning approved without conditions starts the map update only', async () => {
    const id = await decidedApp('REZ', 'approved', d('2027-05-03'))
    expect((await followUpClocks(id)).map((c) => c.ruleKey)).toEqual(['xx.follow.map_update'])
  })

  it('a rezoning approved with conditions starts both', async () => {
    const id = await decidedApp('REZ', 'approved_with_conditions', d('2027-05-03'))
    expect((await followUpClocks(id)).map((c) => c.ruleKey).sort()).toEqual([
      'xx.follow.certificate',
      'xx.follow.map_update',
    ])
  })

  it('a denial starts neither', async () => {
    expect(await followUpClocks(await decidedApp('REZ', 'denied', d('2027-05-03')))).toEqual([])
  })

  it('a second final action supersedes open follow-ups and restarts them from its own date', async () => {
    const id = await decidedApp('REZ', 'approved_with_conditions', d('2027-08-15'))
    await finalAction(id, 'approved_with_conditions', d('2027-08-05'))
    const rows = await followUpClocks(id)
    expect(rows.filter((c) => c.status === 'superseded').map((c) => c.startDate)).toEqual([
      '2027-08-15',
      '2027-08-15',
    ])
    expect(
      rows.filter((c) => c.status === 'running').map((c) => [c.startDate, c.currentDue]),
    ).toEqual([
      ['2027-08-05', '2027-09-06'],
      ['2027-08-05', '2027-09-06'],
    ])
  })

  it('a second final action that denies ends the follow-ups without restarting them', async () => {
    const id = await decidedApp('REZ', 'approved_with_conditions', d('2027-08-15'))
    await finalAction(id, 'denied', d('2027-08-05'))
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['superseded', 'superseded'])
  })

  it('an overdue follow-up is superseded, not duplicated, by a later final action', async () => {
    const id = await decidedApp('VARF', 'approved', d('2027-05-03'))
    await runJob(handle.db, clocksDailyJob, { today: d('2027-06-10') }, signal)
    await finalAction(id, 'approved', d('2027-06-10'))
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['superseded', 'running'])
  })

  it('follow-ups keep running when the issued approval closes', async () => {
    const id = await issuedApp('REZ', 'approved_with_conditions', d('2027-05-03'))
    await moveTo(id, 'closed', { closureReason: 'issuance' })
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['running', 'running'])
  })

  it('withdrawal stops them', async () => {
    const id = await decidedApp('REZ', 'approved_with_conditions', d('2027-05-03'))
    await moveTo(id, 'withdrawn')
    expect((await followUpClocks(id)).map((c) => c.status)).toEqual(['stopped', 'stopped'])
  })

  it('a board decision recorded through recordDecision starts the follow-up from the vote date', async () => {
    const held = await heldXxHearing(handle.db, world)
    await recordDecision(
      handle.db,
      world.staff,
      {
        ...held,
        votedOn: d('2027-04-15'),
        outcome: 'approved',
        motion: 'Approve.',
        votes: VOTES,
        findings: 'Meets each criterion.',
      },
      signal,
      BOARD_FIXTURE_NOW,
    )
    expect(
      (await followUpClocks(held.applicationId)).map((c) => [c.startDate, c.currentDue]),
    ).toEqual([['2027-04-15', '2027-05-17']])
  })
})
