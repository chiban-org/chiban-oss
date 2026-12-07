import { and, eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { abutterLists, boardMeetings, hearings } from '@/db/schema'
import { issueList } from '@/features/abutters/issue'
import { generateList } from '@/features/abutters/lists'
import { buildAgenda, publishAgenda } from '@/features/agendas/agendas'
import { addAppealNode } from '@/features/appeals/graph'
import { recordCompletenessVote, setAcceptanceMeeting } from '@/features/boards/acceptance'
import { inviteBoardMember } from '@/features/boards/members'
import { recordBoardRegionalImpact } from '@/features/boards/regionalImpact'
import { boardIdOf } from '@/features/boards/townBoards'
import { publishNewVersion } from '@/features/config/publish'
import { generateDecisionDocuments } from '@/features/decisions/decisionDocuments'
import { fileDecision } from '@/features/decisions/fileDecision'
import { recordDecision } from '@/features/decisions/recordDecision'
import { recordRegionalTransmittal } from '@/features/decisions/regionalTransmittal'
import { DEMO_DOMAIN } from '@/features/demo/domain'
import { COMMON } from '@/features/demo/seedBoardApps'
import { storyDay } from '@/features/demo/seedCalendar'
import {
  demoDocument,
  holdNoticed,
  issueDraftList,
  meetingId,
  proveChannels,
  schedule,
  ZBA_VOTES,
} from '@/features/demo/seedHearingSupport'
import {
  actorFor,
  type Cast,
  d,
  must,
  noon,
  open,
  type Scenario,
} from '@/features/demo/seedPermitSupport'
import { recordDetermination } from '@/features/determinations/record'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { continueHearing } from '@/features/hearings/continuations'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { type ProofMethod, referenceRequired } from '@/features/notices/proofMethods'
import { recordProof } from '@/features/notices/proofs'
import { plainFrame } from '@/features/pdf/frame'
import { renderPdf } from '@/features/pdf/renderPdf'
import { signOffReview } from '@/features/reviews/assignments'
import { routeToTrc } from '@/features/reviews/trcRouting'
import type { ObjectStore } from '@/features/storage/objectStore'
import type { CivilDate } from '@/types/civilDate'

export async function decideGrantedVariance(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  applicationId: string,
  signal: AbortSignal,
  now: Date,
): Promise<void> {
  const { hearingId, setId } = await schedule(
    db,
    cast,
    applicationId,
    'zba',
    storyDay('2026-09-15'),
    signal,
  )
  await proveChannels(
    db,
    store,
    cast,
    applicationId,
    setId,
    [],
    storyDay('2026-09-01'),
    signal,
    now,
  )
  await holdNoticed(db, cast, hearingId, storyDay('2026-09-15'), signal, now)
  const decision = must(
    await recordDecision(
      db,
      cast.staff,
      {
        applicationId,
        hearingId,
        votedOn: storyDay('2026-09-15'),
        outcome: 'approved',
        motion: 'Move to grant the frontage variance.',
        votes: ZBA_VOTES,
        findings: 'The variance meets each of the five criteria of RSA 674:33 I(a)(2).',
      },
      signal,
      now,
    ),
    'variance granted',
  )
  must(
    await generateDecisionDocuments(db, store, cast.staff, decision.decisionId, signal),
    'variance decision documents',
  )
  must(
    await fileDecision(
      db,
      cast.staff,
      {
        decisionId: decision.decisionId,
        filedOn: storyDay('2026-09-18'),
        minutesDocumentId: await demoDocument(
          db,
          store,
          cast,
          applicationId,
          'Minutes of April 15',
          signal,
        ),
      },
      signal,
      now,
    ),
    'file variance decision',
  )
}

async function openVariance(
  db: Db,
  cast: Cast,
  parcel: string,
  title: string,
  submittedOn: string,
  values: Record<string, unknown>,
  signal: AbortSignal,
  now: Date,
): Promise<Scenario> {
  const s = await open(db, cast, signal, { parcel, title, typeKey: 'VAR', values, submittedOn })
  must(
    await recordBoardRegionalImpact(
      db,
      cast.staff,
      { applicationId: s.applicationId, determination: 'no', municipalityKeys: [] },
      signal,
      now,
    ),
    'regional impact',
  )
  await issueDraftList(db, cast, s, now)
  return s
}

export async function seedContinuedVariance(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  values: Record<string, unknown>,
  signal: AbortSignal,
  now: Date,
) {
  const s = await openVariance(
    db,
    cast,
    '009001000000',
    'Marsh Lane lot coverage variance',
    storyDay('2026-10-26'),
    values,
    signal,
    now,
  )
  const { hearingId, setId } = await schedule(
    db,
    cast,
    s.applicationId,
    'zba',
    storyDay('2026-11-17'),
    signal,
  )
  await proveChannels(
    db,
    store,
    cast,
    s.applicationId,
    setId,
    ['newspaper'],
    storyDay('2026-11-01'),
    signal,
    now,
  )
  must(
    await continueHearing(
      db,
      cast.staff,
      {
        hearingId,
        toMeetingId: await meetingId(db, 'zba', storyDay('2026-12-15')),
        announcedAtMeeting: false,
      },
      signal,
    ),
    'continue without announcement',
  )
}

export async function seedDeniedVariance(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  signal: AbortSignal,
  now: Date,
  values: Record<string, unknown>,
) {
  const s = await openVariance(
    db,
    cast,
    '009017000000',
    'Heron Cove setback variance',
    storyDay('2026-09-02'),
    values,
    signal,
    now,
  )
  const { hearingId, setId } = await schedule(
    db,
    cast,
    s.applicationId,
    'zba',
    storyDay('2026-10-20'),
    signal,
  )
  await proveChannels(
    db,
    store,
    cast,
    s.applicationId,
    setId,
    [],
    storyDay('2026-10-10'),
    signal,
    now,
  )
  await holdNoticed(db, cast, hearingId, storyDay('2026-10-20'), signal, now)
  const decision = must(
    await recordDecision(
      db,
      cast.staff,
      {
        applicationId: s.applicationId,
        hearingId,
        votedOn: storyDay('2026-10-20'),
        outcome: 'denied',
        motion: 'Move to deny the variance.',
        votes: ZBA_VOTES,
        findings: 'The lot can be used without the relief requested.',
        reasonsForDisapproval:
          'The hardship test is not met because a conforming addition is possible.',
      },
      signal,
    ),
    'denial',
  )
  const [node] = await db.query.appealNodes.findMany({
    where: (n, { eq: equals }) => equals(n.decisionId, decision.decisionId),
  })
  must(
    await addAppealNode(
      db,
      cast.staff,
      { parentId: node?.id ?? '', kind: 'rehearing_motion', occurredOn: storyDay('2026-11-02') },
      signal,
      now,
    ),
    'rehearing motion',
  )
}
