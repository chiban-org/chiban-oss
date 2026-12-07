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
import { meetingId } from '@/features/demo/seedHearingSupport'
import { seedSitePlanDecision, seedTrc } from '@/features/demo/seedHearingsSitePlan'
import { seedContinuedVariance, seedDeniedVariance } from '@/features/demo/seedHearingsVariances'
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

export { meetingId, seedMembers } from '@/features/demo/seedHearingSupport'
export { decideGrantedVariance } from '@/features/demo/seedHearingsVariances'

export async function seedHearings(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  scenarios: { sitePlan: Scenario },
  values: Record<string, unknown>,
  signal: AbortSignal,
  now: Date,
): Promise<void> {
  await seedSitePlanDecision(db, store, cast, signal, now)
  await seedContinuedVariance(db, store, cast, values, signal, now)
  await seedDeniedVariance(db, store, cast, signal, now, values)
  await seedTrc(db, cast, scenarios.sitePlan, signal)
  const agendaMeeting = await meetingId(db, 'zba', storyDay('2026-12-15'))
  must(await buildAgenda(db, cast.staff, agendaMeeting, signal), 'build agenda')
  must(await publishAgenda(db, store, cast.staff, agendaMeeting, signal), 'publish agenda')
}
