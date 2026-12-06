import { and, asc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appealNodes } from '@/db/schema'
import { consentDocumentChoices, type DocumentChoice } from '@/features/clocks/consentDocuments'
import { formatCivilDate } from '@/lib/formatDate'

export interface PendingPetitions {
  petitions: { id: string; text: string }[]
  documents: DocumentChoice[]
}

export async function loadPendingPetitions(
  db: DbOrTx,
  applicationId: string,
): Promise<PendingPetitions> {
  const rows = await db
    .select({ id: appealNodes.id, filedOn: appealNodes.occurredOn })
    .from(appealNodes)
    .where(
      and(
        eq(appealNodes.applicationId, applicationId),
        eq(appealNodes.kind, 'court_petition'),
        inArray(appealNodes.status, ['open', 'stayed']),
      ),
    )
    .orderBy(asc(appealNodes.occurredOn))
  if (rows.length === 0) return { petitions: [], documents: [] }
  return {
    petitions: rows.map((r) => ({
      id: r.id,
      text: `Court petition filed ${formatCivilDate(r.filedOn)}`,
    })),
    documents: await consentDocumentChoices(db, applicationId),
  }
}
