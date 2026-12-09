import type { PackManifest } from '@/features/packs/schema/manifest'
import type { PackSourceInput } from './sourceSchema'
import type { SourceIssue } from './statePackFrom'

type Bundle = PackSourceInput['starters'][number]
type Keyed = { key: string }

function suppliedIssue(at: (string | number)[], named: string, supplied: readonly Keyed[]) {
  return {
    path: at,
    message: `names ${named}; the starter supplies ${supplied.map((p) => p.key).join(', ') || 'none'}`,
  }
}

function bundleIssues(bundle: Bundle, i: number): SourceIssue[] {
  const type = bundle.applicationType
  const at = (...rest: (string | number)[]) => ['starters', i, 'applicationType', ...rest]
  const singles: [string, string, Keyed][] = [
    ['formKey', type.formKey, bundle.form],
    ['feeScheduleKey', type.feeScheduleKey, bundle.feeSchedule],
    ['conditionLibraryKey', type.conditionLibraryKey, bundle.conditionLibrary],
  ]
  const lists: [string, readonly string[], readonly Keyed[]][] = [
    ['checklistKeys', type.checklistKeys, bundle.checklists],
    ['templateKeys', type.templateKeys, bundle.templates],
  ]
  return [
    ...singles.flatMap(([field, named, part]) =>
      named === part.key ? [] : [suppliedIssue(at(field), named, [part])],
    ),
    ...lists.flatMap(([field, named, parts]) =>
      named.flatMap((key, j) =>
        parts.some((p) => p.key === key) ? [] : [suppliedIssue(at(field, j), key, parts)],
      ),
    ),
  ]
}

function classificationKeyIssues(source: PackSourceInput): SourceIssue[] {
  const declared = new Set((source.manifest as PackManifest).classifications.map((c) => c.key))
  return (source.classificationKeys ?? []).flatMap((key, i) =>
    declared.has(key)
      ? []
      : [
          {
            path: ['classificationKeys', i],
            message: `no classification ${key} in manifest.classifications`,
          },
        ],
  )
}

function defaultLicenseIssues(source: PackSourceInput): SourceIssue[] {
  const types = new Set(source.starters.map((s) => s.applicationType.key))
  return Object.keys(source.defaultLicenseTypes).flatMap((key) =>
    types.has(key)
      ? []
      : [{ path: ['defaultLicenseTypes', key], message: `no starter has application type ${key}` }],
  )
}

export function starterReferenceIssues(source: PackSourceInput): SourceIssue[] {
  return [
    ...classificationKeyIssues(source),
    ...source.starters.flatMap(bundleIssues),
    ...defaultLicenseIssues(source),
  ]
}
