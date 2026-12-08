import type { CaseKind } from '@/features/lifecycle/caseRef'
import type { Lifecycle } from '../lifecycle'

export const CASE_KINDS_KEEPING_DOCUMENTS: readonly CaseKind[] = [
  'application',
  'enforcement_case',
  'enforcement_order',
  'citation',
  'inspection',
  'records_request',
]

const STEPS_NEEDING_A_CASE_DOCUMENT: readonly string[] = ['performance_guarantee']

export function documentStepIssues(lifecycles: readonly Lifecycle[]): string[] {
  return lifecycles
    .filter((l) => !CASE_KINDS_KEEPING_DOCUMENTS.includes(l.caseKind))
    .flatMap((l) =>
      l.transitions
        .filter((t) => STEPS_NEEDING_A_CASE_DOCUMENT.includes(t.action.type))
        .map(
          (t) =>
            `Lifecycle ${l.key}@${String(l.version)} move ${t.key} is a ${t.action.type} step, whose document_id field takes a document of the case, but a ${l.caseKind} case keeps no documents.`,
        ),
    )
}
