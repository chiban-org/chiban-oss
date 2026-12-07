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
  PB_VOTES,
  proveChannels,
  schedule,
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

async function openDecidedSitePlan(
  db: Db,
  cast: Cast,
  signal: AbortSignal,
  now: Date,
): Promise<Scenario> {
  const s = await open(db, cast, signal, {
    parcel: '009017000000',
    title: 'Bittern Meadow site plan',
    typeKey: 'SPR',
    values: { ...COMMON, gross_floor_area_sq_ft: 5200, parking_spaces: 18 },
    submittedOn: storyDay('2026-07-01'),
  })
  must(
    await recordBoardRegionalImpact(
      db,
      cast.staff,
      {
        applicationId: s.applicationId,
        determination: 'yes',
        municipalityKeys: ['pine_river', 'dunmore'],
      },
      signal,
      now,
    ),
    'regional impact',
  )
  must(
    await recordDetermination(
      db,
      cast.staff,
      {
        applicationId: s.applicationId,
        key: 'nh.des_proximity',
        answer: 'not_within',
        reason: '',
        supplierKey: null,
      },
      signal,
      now,
    ),
    'des determination',
  )
  await issueDraftList(db, cast, s, now)
  const acceptance = await meetingId(db, 'planning_board', storyDay('2026-07-22'))
  must(
    await setAcceptanceMeeting(
      db,
      cast.staff,
      { applicationId: s.applicationId, meetingId: acceptance },
      signal,
    ),
    'acceptance meeting',
  )
  must(
    await recordCompletenessVote(
      db,
      cast.staff,
      {
        applicationId: s.applicationId,
        meetingId: acceptance,
        votedOn: storyDay('2026-07-22'),
        outcome: 'accepted',
      },
      signal,
    ),
    'completeness vote',
  )
  return s
}

export async function seedSitePlanDecision(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  signal: AbortSignal,
  now: Date,
) {
  const site = await openDecidedSitePlan(db, cast, signal, now)
  const { hearingId, setId } = await schedule(
    db,
    cast,
    site.applicationId,
    'planning_board',
    storyDay('2026-10-14'),
    signal,
  )
  await proveChannels(
    db,
    store,
    cast,
    site.applicationId,
    setId,
    [],
    storyDay('2026-09-25'),
    signal,
    now,
  )
  await holdNoticed(db, cast, hearingId, storyDay('2026-10-14'), signal, now)
  const decision = must(
    await recordDecision(
      db,
      cast.staff,
      {
        applicationId: site.applicationId,
        hearingId,
        votedOn: storyDay('2026-10-14'),
        outcome: 'approved_with_conditions',
        motion: 'Move to approve with the conditions as read.',
        votes: PB_VOTES,
        findings: 'The plan meets the site plan regulations for drainage, access, and screening.',
        conditions: [
          { code: 'C1', text: 'File the stamped drainage report.', precedent: true },
          { code: 'C2', text: 'Shield all exterior lights.', precedent: false },
        ],
      },
      signal,
    ),
    'site plan decision',
  )
  must(
    await generateDecisionDocuments(db, store, cast.staff, decision.decisionId, signal),
    'decision documents',
  )
  must(
    await fileDecision(
      db,
      cast.staff,
      {
        decisionId: decision.decisionId,
        filedOn: storyDay('2026-10-21'),
        minutesDocumentId: await demoDocument(
          db,
          store,
          cast,
          site.applicationId,
          'Minutes of October 14',
          signal,
          'attachment',
        ),
      },
      signal,
      now,
    ),
    'file decision',
  )
  must(
    await recordRegionalTransmittal(db, cast.staff, decision.decisionId, signal, now),
    'transmittal',
  )
}

export async function seedTrc(db: Db, cast: Cast, application: Scenario, signal: AbortSignal) {
  const ids: Record<string, string> = {}
  for (const local of ['fire', 'works', 'reviewer']) {
    const actor = await actorFor(db, local, signal)
    ids[local] = actor.userId
  }
  const published = await db.transaction((tx) =>
    publishNewVersion(
      tx,
      cast.admin,
      {
        kind: 'review_routes',
        key: 'default',
        body: {
          key: 'default',
          departments: [
            { key: 'fire', label: 'Fire', reviewerUserIds: [ids.fire ?? ''] },
            { key: 'public_works', label: 'Public Works', reviewerUserIds: [ids.works ?? ''] },
            { key: 'police', label: 'Police', reviewerUserIds: [ids.reviewer ?? ''] },
          ],
          routes: [
            {
              applicationTypeKey: 'SPR',
              departmentKeys: ['fire', 'public_works', 'police'],
              commentDueDaysBeforeMeeting: 7,
            },
          ],
        },
      },
      'config.publish',
      signal,
    ),
  )
  must(published, 'publish review routes')
  must(
    await routeToTrc(db, cast.staff, { applicationId: application.applicationId }, signal),
    'route to TRC',
  )
  const fire = await actorFor(db, 'fire', signal)
  const [assignment] = await db.query.reviewAssignments.findMany({
    where: (a, { and: both, eq: equals }) =>
      both(
        equals(a.applicationId, application.applicationId),
        equals(a.reviewerUserId, fire.userId),
      ),
  })
  must(
    await signOffReview(db, fire, { assignmentId: assignment?.id ?? '' }, signal),
    'fire sign-off',
  )
}
