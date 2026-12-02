import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { answerFor, answersFor, saveAnswer } from '@/features/determinations/answers'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedApplicationRows } from '@/test/migrationsBefore'

const ACTOR = '00000000-0000-4000-8000-000000000001'
const APP = '00000000-0000-4000-8000-0000000000a1'
const OTHER_APP = '00000000-0000-4000-8000-0000000000b2'
let handle: TestDb

const base = {
  applicationId: APP,
  determinedOn: '2027-03-01',
  determinedBy: ACTOR,
}

beforeEach(async () => {
  handle = await makeTestDb()
  await seedApplicationRows(handle.db, [APP, OTHER_APP])
})
afterEach(async () => {
  await handle.drop()
})

describe('determination answers store', () => {
  it('replaces an answer on a second save', async () => {
    await handle.db.transaction(async (tx) => {
      await saveAnswer(tx, {
        ...base,
        determinationKey: 'nh.regional_impact',
        answer: 'previously_determined',
        reference: 'ZBA case 2026-14',
        reason: 'Earlier ruling.',
        supplierKey: 'fernhollow_water',
        suggested: { state: 'known' },
      })
      await saveAnswer(tx, { ...base, determinationKey: 'nh.regional_impact', answer: 'yes' })
    })
    const row = await answerFor(handle.db, APP, 'nh.regional_impact')
    expect(row?.answer).toBe('yes')
    expect(row?.reference).toBeNull()
    expect(row?.reason).toBeNull()
    expect(row?.supplierKey).toBeNull()
    expect(row?.suggested).toBeNull()
  })

  it('returns null when no answer exists', async () => {
    expect(await answerFor(handle.db, APP, 'nh.regional_impact')).toBeNull()
  })

  it('lists every answer for an application by key', async () => {
    await handle.db.transaction(async (tx) => {
      await saveAnswer(tx, { ...base, determinationKey: 'nh.regional_impact', answer: 'no' })
      await saveAnswer(tx, { ...base, determinationKey: 'nh.des_proximity', answer: 'not_within' })
      await saveAnswer(tx, {
        ...base,
        applicationId: OTHER_APP,
        determinationKey: 'me.source_water',
        answer: 'not_within',
      })
    })
    const rows = await answersFor(handle.db, APP)
    expect(rows.map((r) => r.determinationKey)).toEqual(['nh.des_proximity', 'nh.regional_impact'])
  })
})
