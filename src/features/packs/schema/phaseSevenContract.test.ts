import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { EFFECT_RULE_EFFECTS, EffectRuleSchema } from '@/features/packs/schema/rules'
import { XX_PACK } from '@/test/packs/xx'
import { filesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../../..')
const NH = packById('nh')
const SUSPENSION = NH.manifest.rules.find((r) => r.key === 'nh.appeal.suspension')

describe('contract 0.19.0', () => {
  it('keeps only the stay as an effect value', () =>
    expect(EFFECT_RULE_EFFECTS).toEqual(['stay_enforcement_on_appeal']))

  it('refuses the removed suspension value', () =>
    expect(
      EffectRuleSchema.safeParse({ ...SUSPENSION, effect: 'suspend_on_appeal_of_issuance' })
        .success,
    ).toBe(false))

  it('keeps the NH suspension rule, bound and labelled, with no effect', () =>
    expect(SUSPENSION).toEqual({
      kind: 'effect',
      key: 'nh.appeal.suspension',
      version: 1,
      label: 'Suspended by appeal (RSA 676:6)',
      citation: { label: 'RSA 676:6', url: 'https://gc.nh.gov/rsa/html/LXIV/676/676-6.htm' },
      overridePolicy: { policy: 'fixed' },
    }))

  it('leaves the value in no source file', async () =>
    expect(
      await filesMatching(
        ['src', 'packs', 'scripts', 'e2e'].map((r) => path.join(ROOT, r)),
        /suspend_on_appeal_of_issuance/,
      ),
    ).toEqual([]))

  it('bumps every pack to 0.19.0', () =>
    expect(
      [packById('nh'), packById('me'), packById('ky'), XX_PACK].map((p) => p.manifest.version),
    ).toEqual(['0.19.0', '0.19.0', '0.19.0', '0.19.0']))
})
