import { desc, eq } from 'drizzle-orm'
import { citations, enforcementCases } from '@/db/schema'
import { citationBoardName, citationDocumentInput } from '@/features/citations/citationPdf'
import { citationRuleAt } from '@/features/citations/citationRule'
import { designationOn } from '@/features/enforcement/designations'
import { documentFrame } from '@/features/pdf/documentFrame'
import { type PreviewSource, SAMPLE_LIMIT } from '@/features/templates/preview/previewTypes'
import type { CivilDate } from '@/types/civilDate'

export const CITATION_SOURCE: PreviewSource = {
  async samples({ db, signal }) {
    signal.throwIfAborted()
    const rows = await db
      .select({ id: citations.id, number: citations.number, name: citations.violatorName })
      .from(citations)
      .orderBy(desc(citations.createdAt))
      .limit(SAMPLE_LIMIT)
    return rows.map((r) => ({ id: r.id, label: `${r.number}, ${r.name}` }))
  },
  async input({ db, signal }, id) {
    const [row] = await db
      .select({ citation: citations, property: enforcementCases.locationText })
      .from(citations)
      .innerJoin(enforcementCases, eq(enforcementCases.id, citations.caseId))
      .where(eq(citations.id, id))
    if (row === undefined) return null
    const { citation } = row
    const designation = await designationOn(db, citation.officerId, citation.issuedOn as CivilDate)
    return citationDocumentInput({
      citation,
      rule: citationRuleAt(citation.ruleKey, citation.ruleVersion),
      property: row.property,
      officerTitle: designation?.title ?? 'Code enforcement officer',
      boardName: await citationBoardName(db, signal),
      frame: await documentFrame(db, {}, signal),
    })
  },
}
