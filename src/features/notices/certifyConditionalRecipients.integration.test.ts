import { randomUUID } from 'node:crypto'
import { NH_PACK } from '@packs/nh'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { deriveNoticeItems } from '@/features/notices/deriveItems'
import { rolesMissingFromNotices } from '@/features/notices/requiredRecipients'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { issueListWithRecipients, recipient, recordDesProximity } from '@/test/noticeFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function noticeSetBeforeRegionalImpactIsFound(): Promise<{ id: string; setId: string }> {
  const id = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
  await recordNoRegionalImpact(handle.db, world, id, 'no')
  await recordDesProximity(handle.db, world, id, 'not_within')
  await issueListWithRecipients(handle.db, world, id, [recipient(1)])
  const derived = await handle.db.transaction((tx) =>
    deriveNoticeItems(
      tx,
      {
        subjectKind: 'hearing',
        subjectId: randomUUID(),
        applicationId: id,
        anchorDate: '2027-04-14' as CivilDate,
        stage: 'before_hearing',
      },
      signal,
    ),
  )
  if (!derived.ok) throw new Error(derived.error)
  await recordNoRegionalImpact(handle.db, world, id, 'yes')
  return { id, setId: derived.value.setId }
}

function missing(applicationId: string, setId: string) {
  return rolesMissingFromNotices(
    handle.db,
    { applicationId, setId, stage: 'before_hearing' },
    signal,
  )
}

describe('certifying notice when a determination later makes a conditional recipient required', () => {
  it('leaves the recipient to the list check for a classification without the field', async () => {
    const { id, setId } = await noticeSetBeforeRegionalImpactIsFound()
    expect(await missing(id, setId)).toEqual([])
  })

  it('counts the recipient for a classification that certifies conditional recipients', async () => {
    setActivePackForTest({
      ...NH_PACK,
      manifest: {
        ...NH_PACK.manifest,
        classifications: NH_PACK.manifest.classifications.map((c) => ({
          ...c,
          certifyConditionalRecipients: true,
        })),
      },
    })
    const { id, setId } = await noticeSetBeforeRegionalImpactIsFound()
    expect(await missing(id, setId)).toEqual([
      'affected_municipality',
      'regional_planning_commission',
    ])
  })
})
