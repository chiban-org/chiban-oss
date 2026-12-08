import { z } from 'zod'

export const CASE_KINDS = [
  'application',
  'enforcement_case',
  'enforcement_order',
  'citation',
  'inspection',
  'records_request',
  'appeal',
  'project_case',
  'town_case',
  'recorded_instrument',
] as const

export type CaseKind = (typeof CASE_KINDS)[number]
export const CaseKindSchema = z.enum(CASE_KINDS)

export interface CaseRef {
  kind: CaseKind
  id: string
}

export const PRE_FILING_STATE = 'draft'

export const DISCARDED_DRAFT_STATE = 'withdrawn'

export function isDiscardedDraft(row: { state: string; receivedDate: string | null }): boolean {
  return row.state === DISCARDED_DRAFT_STATE && row.receivedDate === null
}

export function caseLabel(ref: CaseRef): string {
  return `${ref.kind}:${ref.id}`
}
