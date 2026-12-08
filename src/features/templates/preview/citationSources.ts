import { desc, eq } from 'drizzle-orm'
import { citationFinalOrders, citations, enforcementCases } from '@/db/schema'
import { withResponseDue } from '@/features/citations/citationCase'
import {
  citationBoardName,
  citationDocumentInput,
  finalOrderDocumentInput,
} from '@/features/citations/citationPdf'
import { citationRuleAt } from '@/features/citations/citationRule'
import { designationOn } from '@/features/enforcement/designations'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { currentParty } from '@/features/parties/currentParty'
import { documentFrame } from '@/features/pdf/documentFrame'
import {
  type PreviewScope,
  type PreviewSource,
  SAMPLE_LIMIT,
} from '@/features/templates/preview/previewTypes'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

async function respondentOn(
  scope: PreviewScope,
  citationId: string,
  on: CivilDate,
): Promise<{ respondentName?: string }> {
  const ref: CaseRef = { kind: 'citation', id: citationId }
  const name = await currentParty(scope.db, ref, { role: 'respondent', on }, scope.signal)
  return name === null ? {} : { respondentName: name }
}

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
  async input(scope, id) {
    const { db, signal } = scope
    const [row] = await db
      .select({ citation: citations, property: enforcementCases.locationText })
      .from(citations)
      .innerJoin(enforcementCases, eq(enforcementCases.id, citations.caseId))
      .where(eq(citations.id, id))
    if (row === undefined) return null
    const { citation } = row
    const designation = await designationOn(db, citation.officerId, citation.issuedOn as CivilDate)
    return citationDocumentInput({
      citation: await withResponseDue(db, citation),
      rule: citationRuleAt(citation.ruleKey, citation.ruleVersion),
      property: row.property,
      officerTitle: designation?.title ?? 'Code enforcement officer',
      boardName: await citationBoardName(db, signal),
      frame: await documentFrame(db, {}, signal),
      ...(await respondentOn(scope, citation.id, await townToday(db, new Date(), signal))),
    })
  },
}

export const CITATION_FINAL_ORDER_SOURCE: PreviewSource = {
  async samples({ db, signal }) {
    signal.throwIfAborted()
    const rows = await db
      .select({
        id: citationFinalOrders.id,
        number: citations.number,
        kind: citationFinalOrders.kind,
      })
      .from(citationFinalOrders)
      .innerJoin(citations, eq(citations.id, citationFinalOrders.citationId))
      .orderBy(desc(citationFinalOrders.createdAt))
      .limit(SAMPLE_LIMIT)
    return rows.map((r) => ({ id: r.id, label: `${r.number}, ${FINAL_ORDER_KIND_WORDS[r.kind]}` }))
  },
  async input(scope, id) {
    const { db, signal } = scope
    const [row] = await db
      .select({ order: citationFinalOrders, citation: citations })
      .from(citationFinalOrders)
      .innerJoin(citations, eq(citations.id, citationFinalOrders.citationId))
      .where(eq(citationFinalOrders.id, id))
    if (row === undefined) return null
    return finalOrderDocumentInput({
      citation: await withResponseDue(db, row.citation),
      order: row.order,
      rule: citationRuleAt(row.citation.ruleKey, row.citation.ruleVersion),
      boardName: await citationBoardName(db, signal),
      frame: await documentFrame(db, {}, signal),
      ...(await respondentOn(scope, row.citation.id, row.order.enteredOn as CivilDate)),
    })
  },
}

const FINAL_ORDER_KIND_WORDS = {
  default_no_response: 'final by default',
  default_no_appearance: 'final after non-appearance',
  hearing_upheld: 'upheld at hearing',
  hearing_dismissed: 'dismissed at hearing',
} as const
