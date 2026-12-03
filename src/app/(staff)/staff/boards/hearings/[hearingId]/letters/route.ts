import { eq } from 'drizzle-orm'
import { db } from '@/db/client'
import { hearings } from '@/db/schema'
import { requireStaffActor } from '@/server/requireStaff'
import { noticeLettersResponse, plainResponse, UUID } from './lettersResponse'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TIMEOUT_MS = 30_000

export async function GET(
  request: Request,
  { params }: { params: Promise<{ hearingId: string }> },
): Promise<Response> {
  const { hearingId } = await params
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const actor = await requireStaffActor(signal)
  if (!UUID.test(hearingId)) return plainResponse(404, 'Not found')
  const [hearing] = await db.select().from(hearings).where(eq(hearings.id, hearingId))
  if (hearing === undefined) return plainResponse(404, 'Not found')
  return await noticeLettersResponse(request, actor, hearing.noticeSetId, signal)
}
