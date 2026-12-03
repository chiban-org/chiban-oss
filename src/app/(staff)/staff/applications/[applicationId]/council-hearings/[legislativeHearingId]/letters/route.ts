import { and, eq } from 'drizzle-orm'
import {
  noticeLettersResponse,
  plainResponse,
  UUID,
} from '@/app/(staff)/staff/boards/hearings/[hearingId]/letters/lettersResponse'
import { db } from '@/db/client'
import { legislativeHearings } from '@/db/schema'
import { requireStaffActor } from '@/server/requireStaff'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const TIMEOUT_MS = 30_000

export async function GET(
  request: Request,
  { params }: { params: Promise<{ applicationId: string; legislativeHearingId: string }> },
): Promise<Response> {
  const { applicationId, legislativeHearingId } = await params
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const actor = await requireStaffActor(signal)
  if (!UUID.test(applicationId) || !UUID.test(legislativeHearingId)) {
    return plainResponse(404, 'Not found')
  }
  const [hearing] = await db
    .select({ noticeSetId: legislativeHearings.noticeSetId })
    .from(legislativeHearings)
    .where(
      and(
        eq(legislativeHearings.id, legislativeHearingId),
        eq(legislativeHearings.applicationId, applicationId),
      ),
    )
  if (hearing === undefined) return plainResponse(404, 'Not found')
  return await noticeLettersResponse(request, actor, hearing.noticeSetId, signal)
}
