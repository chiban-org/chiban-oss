import type { DbOrTx, Tx } from '@/db/client'
import { answersFor } from '@/features/determinations/answers'
import {
  answerSatisfies,
  packDeterminations,
  regionalImpactDetermination,
} from '@/features/determinations/declared'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'
import { clockFactConditions } from '@/features/packs/schema/clockFacts'

export type DeterminationFlags = Readonly<Record<string, boolean | null>>

export function clockDeterminationKeys(ruleKey: string): string[] {
  const rule = ruleByKey(loadPack(), ruleKey)
  return rule.kind === 'clock'
    ? clockFactConditions(rule).flatMap((c) => (c.fact === 'determination' ? [c.key] : []))
    : []
}

export function neededDeterminations(
  requirements: readonly NoticeRequirementRule[],
  stage: NoticeRequirementRule['stage'],
): string[] {
  const named = requirements.flatMap((r) =>
    r.stage === stage && r.onlyWhen !== undefined ? [r.onlyWhen] : [],
  )
  const leadCases = requirements.flatMap((r) =>
    r.stage === stage ? clockDeterminationKeys(r.leadRuleKey) : [],
  )
  const regional = stage === 'before_hearing' ? regionalImpactDetermination() : null
  return [...new Set([...named, ...leadCases, ...(regional === null ? [] : [regional.key])])].sort()
}

export function conditionalRecipientDeterminations(
  classification: ProceedingClassification,
  requirements: readonly NoticeRequirementRule[],
  stage: NoticeRequirementRule['stage'],
): string[] {
  const conditional = classification.abutters?.conditionalRoles ?? []
  const roles = new Set(
    requirements.flatMap((r) =>
      r.stage === stage && 'roles' in r.recipients ? r.recipients.roles : [],
    ),
  )
  return [...new Set(conditional.filter((c) => roles.has(c.role)).map((c) => c.when))].sort()
}

export async function recordedFlags(
  db: DbOrTx,
  applicationId: string,
): Promise<DeterminationFlags> {
  const declared = packDeterminations()
  const entries = (await answersFor(db, applicationId)).flatMap((row) => {
    const determination = declared.find((d) => d.key === row.determinationKey)
    return determination === undefined
      ? []
      : [[row.determinationKey, answerSatisfies(determination, row.answer)] as const]
  })
  return Object.fromEntries(entries)
}

export async function requiredFlags(
  db: Tx,
  applicationId: string,
  needed: readonly string[],
): Promise<DeterminationFlags | null> {
  const flags = await recordedFlags(db, applicationId)
  return needed.some((key) => flags[key] === undefined || flags[key] === null) ? null : flags
}

export async function possibleFlags(
  db: DbOrTx,
  applicationId: string,
  keys: readonly string[],
): Promise<DeterminationFlags[]> {
  const recorded = await recordedFlags(db, applicationId)
  return keys.reduce<Record<string, boolean>[]>(
    (assignments, key) => {
      const known = recorded[key]
      const values = known === undefined || known === null ? [true, false] : [known]
      return assignments.flatMap((assignment) =>
        values.map((value) => ({ ...assignment, [key]: value })),
      )
    },
    [{}],
  )
}
