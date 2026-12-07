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

const METHOD: Record<string, ProofMethod> = {
  verified_mail: 'certificate_of_mailing',
  certified_mail: 'certified_mail',
  first_class_mail: 'first_class_mail',
  newspaper: 'newspaper_publication',
  public_posting: 'posting',
  bulletin_board: 'posting',
  website: 'website_posting',
}

function votes(names: readonly string[]) {
  const members = names.map((name, index) => ({
    name,
    vote: index === names.length - 1 ? ('against' as const) : ('for' as const),
  }))
  return { for: names.length - 1, against: 1, abstain: 0, members }
}

export const PB_SEATS = [
  ['pb.member', 'Robin Vale'],
  ['pb.reed', 'Morgan Reed'],
  ['pb.lund', 'Casey Lund'],
  ['pb.stone', 'Avery Stone'],
  ['pb.thorn', 'Lee Thorn'],
] as const
export const ZBA_SEATS = [
  ['zba.member', 'Drew Hale'],
  ['zba.marsh', 'Jules Marsh'],
  ['zba.fenn', 'Toby Fenn'],
  ['zba.birch', 'Nell Birch'],
  ['zba.quill', 'Quinn Quill'],
] as const
export const PB_VOTES = votes(PB_SEATS.map(([, name]) => name))
export const ZBA_VOTES = votes(ZBA_SEATS.map(([, name]) => name))

export async function meetingId(
  db: Db,
  board: 'planning_board' | 'zba',
  date: string,
): Promise<string> {
  const [row] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(
      and(
        eq(boardMeetings.boardId, await boardIdOf(db, board)),
        eq(boardMeetings.meetingDate, date),
      ),
    )
  return row?.id ?? ''
}

export async function demoDocument(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  applicationId: string,
  title: string,
  signal: AbortSignal,
  docKind: 'notice_proof' | 'attachment' = 'notice_proof',
): Promise<string> {
  const pdf = await renderPdf({
    title,
    frame: plainFrame('Town of Alder Pond'),
    scale: 'document',
    blocks: [{ kind: 'paragraph', text: `${title}. Demonstration record.` }],
  })
  return await db.transaction(async (tx) => {
    const stored = await storeGeneratedBytes(tx, store, pdf, 'application/pdf', signal)
    const attached = await attachDocument(
      tx,
      cast.staff,
      {
        target: { kind: 'application', id: applicationId },
        title,
        docKind,
        file: {
          sha256: stored.sha256,
          filename: `${stored.sha256.slice(0, 8)}.pdf`,
          contentType: 'application/pdf',
        },
        audiences: ['reviewers'],
      },
      signal,
    )
    return attached.documentId
  })
}

export async function proveChannels(
  db: Db,
  store: ObjectStore,
  cast: Cast,
  applicationId: string,
  setId: string,
  skip: string[],
  effectiveOn: CivilDate,
  signal: AbortSignal,
  now: Date,
): Promise<void> {
  const status = await noticeStatus(db, setId, signal)
  for (const channel of new Set(status.items.map((i) => i.channel))) {
    if (skip.includes(channel)) continue
    const method = METHOD[channel]
    if (method === undefined) continue
    must(
      await recordProof(
        db,
        cast.staff,
        {
          itemIds: status.items.filter((i) => i.channel === channel).map((i) => i.itemId),
          method,
          reference: referenceRequired(method) ? 'RR-2026-0142' : null,
          effectiveOn,
          documentId: await demoDocument(db, store, cast, applicationId, 'Proof of notice', signal),
        },
        signal,
        now,
      ),
      `proof ${channel}`,
    )
  }
}

function openedAt(date: string): Date {
  const meeting = noon(date)
  const now = new Date()
  return meeting < now ? meeting : now
}

export async function schedule(
  db: Db,
  cast: Cast,
  applicationId: string,
  board: 'planning_board' | 'zba',
  date: string,
  signal: AbortSignal,
) {
  const made = must(
    await scheduleHearing(
      db,
      cast.staff,
      { applicationId, meetingId: await meetingId(db, board, date), kind: 'public_hearing' },
      signal,
      openedAt(date),
    ),
    `hearing ${date}`,
  )
  const [row] = await db.select().from(hearings).where(eq(hearings.id, made.hearingId))
  return { hearingId: made.hearingId, setId: row?.noticeSetId ?? '' }
}

export async function holdNoticed(
  db: Db,
  cast: Cast,
  hearingId: string,
  heldOn: string,
  signal: AbortSignal,
  now: Date,
) {
  must(
    await markProperlyNoticed(db, cast.staff, hearingId, signal, now),
    `properly noticed ${hearingId}`,
  )
  must(await markHearingHeld(db, cast.staff, { hearingId, heldOn: d(heldOn) }, signal, now), 'held')
}

export async function issueDraftList(db: Db, cast: Cast, s: Scenario, now: Date) {
  const [draft] = await db
    .select()
    .from(abutterLists)
    .where(and(eq(abutterLists.applicationId, s.applicationId), eq(abutterLists.status, 'draft')))
  const listId =
    draft?.id ??
    must(
      await generateList(db, cast.staff, { applicationId: s.applicationId }, s.signal, now),
      'list',
    ).listId
  must(await issueList(db, cast.staff, { listId }, s.signal, now), 'issue list')
}

export async function seedMembers(db: Db, cast: Cast, signal: AbortSignal) {
  for (const [local, name, board] of [
    ...PB_SEATS.map(([l, n]) => [l, n, 'planning_board'] as const),
    ...ZBA_SEATS.map(([l, n]) => [l, n, 'zba'] as const),
  ]) {
    must(
      await inviteBoardMember(
        db,
        createMemoryTransport(),
        cast.admin,
        {
          email: `${local}@${DEMO_DOMAIN}`,
          displayName: name,
          boardId: await boardIdOf(db, board),
          title: 'member',
          termStart: storyDay('2026-01-01'),
        },
        signal,
      ),
      `member ${local}`,
    )
  }
}
