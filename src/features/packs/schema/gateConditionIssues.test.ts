import { describe, expect, it } from 'vitest'
import type { OnlyWhen, PackRule } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_CONDITION_GATE, XX_RELIANCE_READY } from '@/test/packs/xx/conditionGate'

function issuesWith(condition: OnlyWhen): string[] {
  const m = XX_CONDITION_GATE.manifest
  const rules: PackRule[] = m.rules.map((r) =>
    r.kind === 'gate' && r.key === XX_RELIANCE_READY ? { ...r, condition } : r,
  )
  const parsed = PackManifestSchema.safeParse({ ...m, rules })
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const AT = `gate ${XX_RELIANCE_READY} condition`

describe('the references a gate condition names', () => {
  it('accepts the declared condition gate', () =>
    expect(PackManifestSchema.safeParse(XX_CONDITION_GATE.manifest).success).toBe(true))

  it('refuses a misspelled link kind', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: 'xx.relise_on',
        quantifier: 'none',
        match: { direction: 'outgoing', inCategory: ['open'] },
      }),
    ).toContain(`${AT} names link kind xx.relise_on, which the pack does not declare`))

  it('refuses an event nothing emits', () =>
    expect(issuesWith({ fact: 'event', event: 'xx.nothing', occurred: true })).toContain(
      `${AT} names event xx.nothing, which nothing emits`,
    ))

  it('refuses a slot the pack does not declare', () =>
    expect(issuesWith({ fact: 'slot', slot: 'xx.nope' })).toContain(
      `${AT} names slot xx.nope, which the pack does not declare`,
    ))

  it('refuses a determination the pack does not declare', () =>
    expect(issuesWith({ fact: 'determination', key: 'xx.nope', is: true })).toContain(
      `${AT} names determination xx.nope, which the pack does not declare`,
    ))
})
