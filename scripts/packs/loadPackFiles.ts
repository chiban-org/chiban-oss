import type { z } from 'zod'
import type { AppError } from '@/constants/errorIds'
import { applicationTypeIssues } from '@/features/applications/applicationTypeFields'
import { feeScheduleIssues } from '@/features/fees/feeScheduleBody'
import { packPartIssues } from '@/features/packs/schema/packPartIssues'
import type { StatePack } from '@/features/packs/schema/statePack'
import type { PackCode } from '@/features/packs/source/packCode'
import {
  type PackSource,
  type PackSourceInput,
  PackSourceSchema,
} from '@/features/packs/source/sourceSchema'
import { starterReferenceIssues } from '@/features/packs/source/starterReferenceIssues'
import { sourceReferenceIssues, statePackFrom } from '@/features/packs/source/statePackFrom'
import { assemblePack } from './yaml/assemble'
import { driftIssues, keyDrift } from './yaml/keyDrift'
import { paramsDriftIssues } from './yaml/paramsDrift'
import type { Provenance } from './yaml/provenance'
import { formatIssues, packInvalid, type SourceIssue } from './yaml/sourceIssues'
import { matchedIssues } from './yaml/unionIssues'

export type LoadResult =
  | { ok: true; source: PackSourceInput; pack: StatePack }
  | { ok: false; error: AppError }

type Located = { root: string; provenance: Provenance; tree: unknown }

function zodIssues(
  prefix: (string | number)[],
  issues: readonly z.core.$ZodIssue[],
  input: unknown,
): SourceIssue[] {
  return issues
    .flatMap((issue) => matchedIssues(issue, input))
    .map((issue) => {
      const path = issue.path.map((p) => (typeof p === 'symbol' ? String(p) : p))
      const pathless = path.length === 1 && path[0] === 'manifest' && issue.code === 'custom'
      return { path: pathless ? [] : [...prefix, ...path], message: issue.message }
    })
}

function sourceIssues(tree: unknown): { parsed: PackSource | null; issues: SourceIssue[] } {
  const parsed = PackSourceSchema.safeParse(tree)
  if (!parsed.success) return { parsed: null, issues: zodIssues([], parsed.error.issues, tree) }
  return {
    parsed: parsed.data,
    issues: [
      ...driftIssues(keyDrift(tree, parsed.data)),
      ...paramsDriftIssues(parsed.data.manifest),
    ],
  }
}

function crossIssues(source: PackSourceInput, parsed: PackSource, code: PackCode): SourceIssue[] {
  return [
    ...sourceReferenceIssues(source, code),
    ...starterReferenceIssues(source),
    ...packPartIssues(parsed.manifest, {
      appealRoutes: parsed.appealRoutes,
      countingProfiles: parsed.countingProfiles,
      portal: parsed.portal,
      starters: parsed.starters,
    }),
  ]
}

function starterIssues(pack: StatePack, source: PackSourceInput): SourceIssue[] {
  return source.starters.flatMap((starter, i) => [
    ...zodIssues(
      ['starters', i, 'applicationType'],
      applicationTypeIssues(pack, starter.applicationType),
      starter.applicationType,
    ),
    ...zodIssues(
      ['starters', i, 'feeSchedule'],
      feeScheduleIssues(pack, starter.feeSchedule),
      starter.feeSchedule,
    ),
  ])
}

function failed(at: Located, issues: readonly SourceIssue[]): LoadResult {
  return { ok: false, error: packInvalid(formatIssues(at.root, at.provenance, at.tree, issues)) }
}

export function loadPackFiles(
  root: string,
  files: ReadonlyMap<string, string>,
  code: PackCode,
): LoadResult {
  const assembled = assemblePack(root, files)
  if (!assembled.ok) return { ok: false, error: packInvalid(assembled.issues) }
  const at: Located = { root, provenance: assembled.provenance, tree: assembled.tree }
  const { parsed, issues } = sourceIssues(assembled.tree)
  if (parsed === null || issues.length > 0) return failed(at, issues)
  const source = assembled.tree as PackSourceInput
  const crossing = crossIssues(source, parsed, code)
  if (crossing.length > 0) return failed(at, crossing)
  const pack = statePackFrom(source, code)
  const starters = starterIssues(pack, source)
  if (starters.length > 0) return failed(at, starters)
  return { ok: true, source, pack }
}
