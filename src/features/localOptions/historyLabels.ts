import { type FieldChange, versionChanges } from '@/features/config/versionChanges'
import type { LocalOptionsDeclaration } from '@/features/packs/schema'

export function localOptionHistoryLabels(decl: LocalOptionsDeclaration): Record<string, string> {
  return {
    ...Object.fromEntries(
      decl.options.map((option) => [`/values/${option.key}`, option.historyLabel ?? option.label]),
    ),
    ...Object.fromEntries(
      decl.townFacts.map((fact) => [`/facts/${fact.key}`, fact.historyLabel ?? fact.label]),
    ),
  }
}

export function localOptionChanges(
  previous: unknown,
  next: unknown,
  decl: LocalOptionsDeclaration,
): FieldChange[] {
  return versionChanges(previous, next, localOptionHistoryLabels(decl)).sort(
    (a, b) => a.label.localeCompare(b.label) || a.path.localeCompare(b.path),
  )
}
