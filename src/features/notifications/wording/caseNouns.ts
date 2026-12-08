import type { CaseKind } from '@/features/lifecycle/caseRef'
import { recordsRequest } from '@/features/packs/vocabulary'

export const CASE_NOUNS: Readonly<Record<CaseKind, string>> = {
  application: 'application',
  enforcement_case: 'enforcement case',
  enforcement_order: 'order',
  citation: 'citation',
  inspection: 'inspection',
  records_request: 'records request',
  appeal: 'appeal',
  project_case: 'project',
  town_case: 'town case',
  recorded_instrument: 'recorded instrument',
}

export function caseNoun(kind: CaseKind): string {
  if (kind === 'records_request') return recordsRequest()
  return new Map<string, string>(Object.entries(CASE_NOUNS)).get(kind) ?? ''
}
