import { describe, expect, it } from 'vitest'
import { PackManifestSchema, type PackRule } from '@/features/packs/schema'
import { XX_CERTIFICATION_KEY } from '@/test/packs/xx/certificationLifecycle'
import {
  XX_AUTOMATIC_CONSEQUENCE,
  XX_AUTOMATIC_KEY,
  XX_REQUEST_CONSEQUENCE,
  XX_REQUEST_KEY,
} from '@/test/packs/xx/operationOfLaw'
import { XX_OPERATION_OF_LAW_LIFECYCLES } from '@/test/packs/xx/operationOfLawLifecycles'

const base = XX_OPERATION_OF_LAW_LIFECYCLES.manifest

function issuesWith(consequences: Record<string, PackRule>, dropDeemedApproval = false): string[] {
  const rules = base.rules.map((r) => consequences[r.key] ?? r)
  const lifecycles = (base.lifecycles ?? []).map((l) =>
    dropDeemedApproval && l.key === XX_CERTIFICATION_KEY
      ? { ...l, transitions: l.transitions.filter((t) => t.key !== 'deemed_approval') }
      : l,
  )
  const parsed = PackManifestSchema.safeParse({ ...base, rules, lifecycles })
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withConsequence(key: string, consequence: unknown): Record<string, PackRule> {
  const rule = base.rules.find((r) => r.key === key)
  return rule?.kind === 'clock' ? { [key]: { ...rule, consequence } as PackRule } : {}
}

describe('a by_operation_of_law consequence on a clock a lifecycle names', () => {
  it('is refused on the clock a review request names', () => {
    expect(issuesWith(withConsequence(XX_REQUEST_KEY, XX_REQUEST_CONSEQUENCE), true)).toContain(
      `clock ${XX_REQUEST_KEY}: by_operation_of_law is refused on a clock a lifecycle names`,
    )
  })

  it('is refused on the clock an operation-of-law move names', () => {
    expect(issuesWith(withConsequence(XX_AUTOMATIC_KEY, XX_AUTOMATIC_CONSEQUENCE))).toContain(
      `clock ${XX_AUTOMATIC_KEY}: by_operation_of_law is refused on a clock a lifecycle names`,
    )
  })

  it('accepts the lifecycle outcome consequence', () => {
    expect(issuesWith({})).toEqual([])
  })
})
