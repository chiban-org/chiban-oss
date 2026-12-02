import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { issueCitation } from '@/features/citations/issue'
import { sendViolationNotice } from '@/features/enforcement/notices'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ObjectStore } from '@/features/storage/objectStore'
import {
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import type { CivilDate } from '@/types/civilDate'
import { err } from '@/types/result'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let store: ObjectStore
let w: CitationWorld
let caseId = ''
let findingId = ''

beforeEach(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
  ;({ caseId, findingId } = await caseWithFinding(handle.db, w))
  const sent = await sendViolationNotice(
    handle.db,
    store,
    w.staff,
    {
      caseId,
      findingIds: [findingId],
      sentOn: '2027-04-01',
      method: 'first_class_mail',
      correctBy: '2027-04-10',
    },
    signal,
  )
  if (!sent.ok) throw new Error(sent.error)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function issueOn(day: string) {
  return issueCitation(
    handle.db,
    store,
    w.staff,
    {
      ...validInput(caseId, findingId, w.entryId),
      issuedOn: d(day),
      offenseOn: d(day),
      offenseAtMinute: 600,
      deliveredToOfficial: { name: 'Dana Clerk', on: d(day) },
    },
    signal,
    new Date(`${day}T20:00:00Z`),
  )
}

describe('a citation for a finding under a notice to correct', () => {
  it('is refused through the correct-by date', async () => {
    expect(await issueOn('2027-04-08')).toEqual(err('cure_period_open'))
    expect(await issueOn('2027-04-10')).toEqual(err('cure_period_open'))
  })

  it('is issued once the correct-by date has passed', async () => {
    expect((await issueOn('2027-04-11')).ok).toBe(true)
  })
})
