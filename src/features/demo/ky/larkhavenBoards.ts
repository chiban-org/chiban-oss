import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { hearings } from '@/db/schema'
import { issueList } from '@/features/abutters/issue'
import { generateList } from '@/features/abutters/lists'
import { scheduleMeeting } from '@/features/boards/meetings'
import { inviteBoardMember } from '@/features/boards/members'
import { boardIdOf } from '@/features/boards/townBoards'
import { appealsMemberLocal, DEMO_DOMAIN } from '@/features/demo/domain'
import {
  day,
  type LarkhavenBoard,
  type LarkhavenContext,
  MEETING_PLACE,
  MEETINGS,
  meetingDay,
  meetingOn,
  noonOf,
} from '@/features/demo/ky/larkhavenContext'
import { LARKHAVEN } from '@/features/demo/ky/larkhavenTown'
import { must } from '@/features/demo/seedPermitSupport'
import { attachDocument } from '@/features/documents/attach'
import { storeGeneratedBytes } from '@/features/files/ingest'
import { markHearingHeld, markProperlyNoticed, scheduleHearing } from '@/features/hearings/hearings'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { type ProofMethod, referenceRequired } from '@/features/notices/proofMethods'
import { recordProof } from '@/features/notices/proofs'
import { loadPack } from '@/features/packs/loadPack'
import { plainFrame } from '@/features/pdf/frame'
import { renderPdf } from '@/features/pdf/renderPdf'
import type { CivilDate } from '@/types/civilDate'

const PLANNING_SEATS = [
  ['pb.member', 'Robin Vale'],
  ['pc.ashby', 'Nora Ashby'],
  ['pc.coyle', 'Gil Coyle'],
  ['pc.tarrant', 'Wren Tarrant'],
  ['pc.ober', 'Silas Ober'],
] as const

const adjustmentSeats = () =>
  [
    [appealsMemberLocal(), 'Drew Hale'],
    ['boa.lindqvist', 'Petra Lindqvist'],
    ['boa.marlow', 'Jonah Marlow'],
    ['boa.pruett', 'Ada Pruett'],
    ['boa.keane', 'Hal Keane'],
  ] as const

export function boardVotes(board: 'planning_commission' | 'board_of_adjustment') {
  const seats = board === 'planning_commission' ? PLANNING_SEATS : adjustmentSeats()
  return {
    for: seats.length,
    against: 0,
    abstain: 0,
    members: seats.map(([, name]) => ({ name, vote: 'for' as const })),
  }
}

export async function seedLarkhavenBoardSetup(ctx: LarkhavenContext): Promise<void> {
  const boards = [
    ['planning_commission', PLANNING_SEATS],
    ['board_of_adjustment', adjustmentSeats()],
  ] as const
  for (const board of Object.keys(MEETINGS) as LarkhavenBoard[]) {
    const schedule = MEETINGS[board]
    const boardId = await boardIdOf(ctx.db, board)
    for (const weeks of schedule.weeks) {
      must(
        await scheduleMeeting(
          ctx.db,
          ctx.cast.staff,
          {
            boardId,
            meetingDate: meetingDay(ctx, schedule, weeks),
            kind: 'regular',
            location: MEETING_PLACE,
          },
          ctx.signal,
        ),
        `meeting ${board} ${weeks}`,
      )
    }
  }
  for (const [board, seats] of boards) {
    const boardId = await boardIdOf(ctx.db, board)
    for (const [local, displayName] of seats) {
      must(
        await inviteBoardMember(
          ctx.db,
          createMemoryTransport(),
          ctx.cast.admin,
          {
            email: `${local}@${DEMO_DOMAIN}`,
            displayName,
            boardId,
            title: 'member',
            termStart: day(ctx, -300),
          },
          ctx.signal,
        ),
        `member ${local}`,
      )
    }
  }
}

const METHOD_FOR_CHANNEL: Partial<Record<string, ProofMethod>> = {
  first_class_mail: 'first_class_mail',
  newspaper: 'newspaper_publication',
  on_property_sign: 'sign_posting',
  public_posting: 'posting',
  bulletin_board: 'posting',
  website: 'website_posting',
}

function methodFor(channel: string, requirementKeys: readonly string[]): ProofMethod | undefined {
  const narrowed = loadPack().rules.find(
    (r) =>
      r.kind === 'notice_requirement' &&
      requirementKeys.includes(r.key) &&
      r.proofMethods !== undefined,
  )
  if (narrowed?.kind === 'notice_requirement' && narrowed.proofMethods !== undefined) {
    return narrowed.proofMethods[0]
  }
  return METHOD_FOR_CHANNEL[channel]
}

export async function demoPdf(
  ctx: LarkhavenContext,
  applicationId: string,
  title: string,
): Promise<string> {
  const pdf = await renderPdf({
    title,
    frame: plainFrame(LARKHAVEN.name),
    scale: 'document',
    blocks: [{ kind: 'paragraph', text: `${title}. Demonstration record.` }],
  })
  return await ctx.db.transaction(async (tx) => {
    const stored = await storeGeneratedBytes(tx, ctx.store, pdf, 'application/pdf', ctx.signal)
    const attached = await attachDocument(
      tx,
      ctx.cast.staff,
      {
        target: { kind: 'application', id: applicationId },
        title,
        docKind: 'notice_proof',
        file: {
          sha256: stored.sha256,
          filename: `${stored.sha256.slice(0, 8)}.pdf`,
          contentType: 'application/pdf',
        },
        audiences: ['reviewers'],
      },
      ctx.signal,
    )
    return attached.documentId
  })
}

export async function issueAbutterList(
  ctx: LarkhavenContext,
  applicationId: string,
  on: CivilDate,
): Promise<void> {
  const now = noonOf(on)
  const made = must(
    await generateList(ctx.db, ctx.cast.staff, { applicationId }, ctx.signal, now),
    'generate list',
  )
  must(
    await issueList(ctx.db, ctx.cast.staff, { listId: made.listId }, ctx.signal, now),
    'issue list',
  )
}

export async function proveNoticeSet(
  ctx: LarkhavenContext,
  applicationId: string,
  setId: string,
  effectiveOn: CivilDate,
): Promise<void> {
  const status = await noticeStatus(ctx.db, setId, ctx.signal)
  for (const channel of new Set(status.items.map((i) => i.channel))) {
    const inChannel = status.items.filter((i) => i.channel === channel)
    const method = methodFor(
      channel,
      inChannel.map((i) => i.requirementKey),
    )
    if (method === undefined) continue
    const itemIds = inChannel.map((i) => i.itemId)
    must(
      await recordProof(
        ctx.db,
        ctx.cast.staff,
        {
          itemIds,
          method,
          reference: referenceRequired(method) ? 'LH-2041' : null,
          effectiveOn,
          documentId: await demoPdf(ctx, applicationId, 'Proof of notice'),
        },
        ctx.signal,
        noonOf(effectiveOn),
      ),
      `proof ${channel}`,
    )
  }
}

export async function scheduleBoardHearing(
  ctx: LarkhavenContext,
  applicationId: string,
  input: { board: LarkhavenBoard; on: CivilDate; now?: Date },
): Promise<{ hearingId: string; setId: string }> {
  const made = must(
    await scheduleHearing(
      ctx.db,
      ctx.cast.staff,
      {
        applicationId,
        meetingId: await meetingOn(ctx, input.board, input.on),
        kind: 'public_hearing',
      },
      ctx.signal,
      input.now,
    ),
    `hearing ${input.on}`,
  )
  const [row] = await ctx.db.select().from(hearings).where(eq(hearings.id, made.hearingId))
  if (row === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `No hearing row for ${input.board} on ${input.on}`)
  }
  return { hearingId: made.hearingId, setId: row.noticeSetId }
}

export async function holdNoticedHearing(
  ctx: LarkhavenContext,
  hearing: { hearingId: string; applicationId: string; setId: string },
  input: { provedOn: CivilDate; heldOn: CivilDate },
): Promise<void> {
  await proveNoticeSet(ctx, hearing.applicationId, hearing.setId, input.provedOn)
  const now = noonOf(input.heldOn)
  must(
    await markProperlyNoticed(ctx.db, ctx.cast.staff, hearing.hearingId, ctx.signal, now),
    'properly noticed',
  )
  must(
    await markHearingHeld(
      ctx.db,
      ctx.cast.staff,
      { hearingId: hearing.hearingId, heldOn: input.heldOn },
      ctx.signal,
      now,
    ),
    'hearing held',
  )
}
