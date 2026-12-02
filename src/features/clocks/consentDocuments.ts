import { desc } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { documents } from '@/db/schema'
import { evidenceOf } from '@/features/documents/evidence'
import type { ClockRule } from '@/features/packs/schema'

export interface DocumentChoice {
  id: string
  label: string
}

export function waiverNeedsWrittenConsent(rule: ClockRule): boolean {
  return rule.waivable && rule.waiverConsent === 'applicant_written'
}

export async function consentDocumentChoices(
  db: DbOrTx,
  applicationId: string,
): Promise<DocumentChoice[]> {
  const rows = await db
    .select({ id: documents.id, title: documents.title })
    .from(documents)
    .where(evidenceOf(applicationId))
    .orderBy(desc(documents.seq))
  return rows.map((r) => ({ id: r.id, label: r.title }))
}
