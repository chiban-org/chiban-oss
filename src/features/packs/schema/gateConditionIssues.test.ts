import { describe, expect, it } from 'vitest'
import type { OnlyWhen, PackRule } from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_CONDITION_GATE, XX_RELIANCE_READY, XX_RELIES_ON } from '@/test/packs/xx/conditionGate'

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

  it('refuses a linked event nothing emits', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: XX_RELIES_ON,
        quantifier: 'none',
        match: { direction: 'outgoing', event: 'xx.mispelt' },
      }),
    ).toContain(`${AT} names event xx.mispelt, which nothing emits`))

  it('refuses a rule the pack does not declare inside a qualifying match', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: XX_RELIES_ON,
        quantifier: 'none',
        match: { direction: 'outgoing', qualifies: [{ fact: 'bound', rule: 'xx.nope' }] },
      }),
    ).toContain(`${AT} names rule xx.nope, which the pack does not declare`))

  it('refuses a hold kind the pack does not declare inside a qualifying match', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: XX_RELIES_ON,
        quantifier: 'none',
        match: { qualifies: { fact: 'hold', kind: 'xx.nope', active: true } },
      }),
    ).toContain(`${AT} names hold kind xx.nope, which the pack does not declare`))

  it('refuses a shape the named link kind does not have', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: XX_RELIES_ON,
        quantifier: 'none',
        match: { direction: 'outgoing', shape: 'child' },
      }),
    ).toContain(`${AT} names shape child, which link kind ${XX_RELIES_ON} does not have`))

  it('accepts a linked event, rule and shape the pack declares', () =>
    expect(
      issuesWith({
        fact: 'linked',
        link: XX_RELIES_ON,
        quantifier: 'none',
        match: {
          direction: 'outgoing',
          event: 'decided',
          shape: 'prerequisite',
          qualifies: [{ fact: 'bound', rule: XX_RELIANCE_READY }],
        },
      }),
    ).toEqual([]))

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
