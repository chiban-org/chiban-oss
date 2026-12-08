import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { caseTransitions, rtkReleases } from '@/db/schema'
import {
  makeReleaseWorld,
  RELEASE_NOW,
  type ReleaseWorld,
  releasableIn,
  releaseIn,
} from '@/features/rtk/releaseWorld'
import { requestDues } from '@/features/rtk/requestDues'
import { rtkRequestView } from '@/features/rtk/requests'
import { recordFirstResponse } from '@/features/rtk/responses'
import type { TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let w: ReleaseWorld
let handle: TestDb

beforeEach(async () => {
  w = await makeReleaseWorld()
  handle = w.handle
})
afterEach(async () => {
  await handle.drop()
})

async function statedOn(respondedOn: string, statedDate: string): Promise<void> {
  const stated = await recordFirstResponse(
    handle.db,
    w.store,
    w.custodian,
    {
      requestId: w.requestId,
      kind: 'time_statement',
      respondedOn: d(respondedOn),
      timeStatement: { statedDate: d(statedDate), delayReason: 'Archive.', costEstimate: [] },
    },
    signal,
    RELEASE_NOW,
  )
  if (!stated.ok) throw new AppError(ErrorIds.DB_INVARIANT, stated.error)
}

async function lastMove() {
  const [move] = await handle.db
    .select()
    .from(caseTransitions)
    .where(
      and(eq(caseTransitions.caseKind, 'records_request'), eq(caseTransitions.caseId, w.requestId)),
    )
    .orderBy(desc(caseTransitions.seq))
  return move
}

describe('a release delivered before a recorded time statement', () => {
  it('is accepted, keeps its delivery date and answers the request on the statement date', async () => {
    await statedOn('2027-07-06', '2027-07-20')
    const statement = await lastMove()
    const doc = await releasableIn(w)
    const released = await releaseIn(
      w,
      [{ documentId: doc.documentId, approvalId: doc.approvalId }],
      { releasedOn: '2027-07-05' },
    )
    expect(released).toMatchObject({ ok: true })
    const [row] = await handle.db
      .select()
      .from(rtkReleases)
      .where(eq(rtkReleases.requestId, w.requestId))
    expect(row?.releasedOn).toBe('2027-07-05')
    const move = await lastMove()
    expect(move?.seq).toBeGreaterThan(statement?.seq ?? Number.MAX_SAFE_INTEGER)
    expect(move?.effectiveOn).toBe('2027-07-06')
    const view = await rtkRequestView(handle.db, w.custodian, w.requestId, d('2027-07-14'), signal)
    expect(view).toMatchObject({ ok: true, value: { status: 'responded', current: null } })
    expect((await requestDues(handle.db, w.requestId)).runningDue).toBeNull()
  })
})
