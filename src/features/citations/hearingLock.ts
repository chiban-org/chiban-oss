import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { type CitationHearingRow, type CitationRow, citationHearings, citations } from '@/db/schema'

export async function lockCitationThenHearing(
  tx: Tx,
  hearingId: string,
): Promise<{ citation: CitationRow; hearing: CitationHearingRow } | null> {
  const [owner] = await tx
    .select({ citationId: citationHearings.citationId })
    .from(citationHearings)
    .where(eq(citationHearings.id, hearingId))
  if (owner === undefined) return null
  const [citation] = await tx
    .select()
    .from(citations)
    .where(eq(citations.id, owner.citationId))
    .for('update')
  const [hearing] = await tx
    .select()
    .from(citationHearings)
    .where(eq(citationHearings.id, hearingId))
    .for('update')
  if (citation === undefined || hearing === undefined) return null
  return { citation, hearing }
}
