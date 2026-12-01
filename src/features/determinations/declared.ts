import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { Determination, ProximityRule } from '@/features/packs/schema'

export function packDeterminations(): readonly Determination[] {
  return loadPack().determinations
}

export function determinationByKey(key: string): Determination {
  const found = packDeterminations().find((d) => d.key === key)
  if (found === undefined) {
    throw new AppError(
      ErrorIds.PACK_UNKNOWN_RULE,
      'The jurisdiction pack has no such determination',
      {
        key,
      },
    )
  }
  return found
}

export function regionalImpactDetermination(): Determination | null {
  const key = packRoles().determinations.regionalImpact
  return key === null ? null : determinationByKey(key)
}

export function requireRegionalImpactDetermination(): Determination {
  const determination = regionalImpactDetermination()
  if (determination === null) {
    throw new AppError(
      ErrorIds.PACK_UNKNOWN_RULE,
      'The jurisdiction pack has no regional impact determination',
    )
  }
  return determination
}

export function proximityDetermination(): {
  rule: ProximityRule
  determination: Determination
} | null {
  const key = packRoles().rules.desProximity
  if (key === null) return null
  const rule = ruleByKey(loadPack(), key)
  if (rule.kind !== 'proximity') {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'The DES notice rule is not a proximity rule', {
      key,
    })
  }
  return { rule, determination: determinationByKey(rule.determinationKey) }
}

export function supplierDetermination(): Determination | null {
  return packDeterminations().find((d) => d.answers.some((a) => a.requires === 'supplier')) ?? null
}

export function requireSupplierDetermination(): Determination {
  const determination = supplierDetermination()
  if (determination === null) {
    throw new AppError(
      ErrorIds.PACK_UNKNOWN_RULE,
      'The jurisdiction pack has no supplier determination',
    )
  }
  return determination
}

export function answerSatisfies(
  determination: Determination,
  answer: string | null,
): boolean | null {
  if (answer === null) return null
  return determination.answers.some((a) => a.key === answer && a.satisfies)
}

export function answerRequires(
  determination: Determination,
  answer: string,
): Determination['answers'][number]['requires'] {
  return determination.answers.find((a) => a.key === answer)?.requires ?? null
}
