import type { DbOrTx } from '@/db/client'
import { activePack } from '@/features/packs/registry'
import type { ResidencyRule } from '@/features/packs/schema'
import { getTownSettings } from '@/features/town/settings'

export const RESIDENCY_NONE = 'none'
export const NO_STATEMENT_LABEL = 'No statement given'
export const NONE_OF_THESE_LABEL = 'None of these'

export type ResidencyIssue = 'residency_required' | 'unknown_residency'

export function residencyRule(): ResidencyRule | null {
  return activePack().recordsRequests.residency
}

export function residencyCategoryIssue(
  value: string | undefined,
  required: boolean,
): ResidencyIssue | null {
  const rule = residencyRule()
  if (rule === null) return null
  if (value === undefined) return required ? 'residency_required' : null
  if (value === RESIDENCY_NONE) return null
  return rule.categories.some((c) => c.key === value) ? null : 'unknown_residency'
}

export function residencyToStore(value: string | undefined): string | null {
  return residencyRule() === null ? null : (value ?? null)
}

export function residencyLabel(value: string | null): string {
  if (value === null) return NO_STATEMENT_LABEL
  if (value === RESIDENCY_NONE) return NONE_OF_THESE_LABEL
  return residencyRule()?.categories.find((c) => c.key === value)?.label ?? value
}

export interface ResidencyQuestion {
  prompt: string
  options: readonly (readonly [string, string])[]
}

export function residencyQuestion(): ResidencyQuestion | null {
  const rule = residencyRule()
  if (rule === null) return null
  return {
    prompt: `Which of these describes you? (${rule.citation})`,
    options: [
      ...rule.categories.map((c) => [c.key, c.label] as const),
      [RESIDENCY_NONE, NONE_OF_THESE_LABEL] as const,
    ],
  }
}

export function residencyDenialAllowed(
  request: { residencyCategory: string | null },
  statementRequired: boolean,
): boolean {
  if (residencyRule() === null) return false
  if (request.residencyCategory === RESIDENCY_NONE) return true
  return request.residencyCategory === null && statementRequired
}

export async function residencyDenialFor(
  db: DbOrTx,
  request: { residencyCategory: string | null },
  signal: AbortSignal,
): Promise<boolean> {
  const settings = await getTownSettings(db, signal)
  return residencyDenialAllowed(
    request,
    settings.ok && settings.value.records.requireResidencyStatement,
  )
}
