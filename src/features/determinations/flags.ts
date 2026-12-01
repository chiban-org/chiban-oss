import type { DbOrTx, Tx } from '@/db/client'
import { answersFor } from '@/features/determinations/answers'
import {
  answerSatisfies,
  packDeterminations,
  regionalImpactDetermination,
} from '@/features/determinations/declared'
import type { NoticeRequirementRule } from '@/features/packs/schema'

export type DeterminationFlags = Readonly<Record<string, boolean | null>>

export function neededDeterminations(
  requirements: readonly NoticeRequirementRule[],
  stage: NoticeRequirementRule['stage'],
): string[] {
  const named = requirements.flatMap((r) =>
    r.stage === stage && r.onlyWhen !== undefined ? [r.onlyWhen] : [],
  )
  const regional = stage === 'before_hearing' ? regionalImpactDetermination() : null
  return [...new Set([...named, ...(regional === null ? [] : [regional.key])])].sort()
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

export async function strictestFlags(
  db: DbOrTx,
  applicationId: string,
  keys: readonly string[],
): Promise<DeterminationFlags> {
  const recorded = await recordedFlags(db, applicationId)
  return Object.fromEntries(keys.map((key) => [key, recorded[key] !== false]))
}
