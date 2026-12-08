import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import {
  XX_CT_CITATION,
  XX_CT_CLOCKS,
  XX_EXTENSION_POOL,
} from '@/test/packs/xx/vocabulary/clockExtensionPools'
import { issuesOf, withManifestField, withRuleField } from '@/test/packs/xx/vocabulary/helpers'
import { poolRemaining } from './extensionPools'

describe('the packs this module reads', () => {
  it('parses the xx lifecycle and the pool variant', () => {
    expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([])
    expect(issuesOf(XX_EXTENSION_POOL.manifest)).toEqual([])
  })
  it.each(['nh', 'me', 'ky'])('adds no issue to %s', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))
})

describe('extension pools', () => {
  const pool = {
    key: 'xx.ct_pool',
    label: 'Hearing and decision extensions',
    capDays: 65,
    citation: XX_CT_CITATION,
  }
  const members = new Set(['xx.ct.hearing_start', 'xx.ct.hearing_close', 'xx.ct.decision'])
  it('sums extensions across the chained clocks', () =>
    expect(
      poolRemaining(
        pool,
        [
          { ruleKey: 'xx.ct.hearing_start', days: 20 },
          { ruleKey: 'xx.ct.hearing_close', days: 15 },
          { ruleKey: 'xx.ct.decision', days: 28 },
          { ruleKey: 'xx.sr.decision', days: 40 },
        ],
        members,
      ),
    ).toBe(2))
  it('refuses an undeclared pool', () =>
    expect(
      issuesOf(
        withRuleField(XX_EXTENSION_POOL.manifest, XX_CT_CLOCKS.decision, {
          extensionPool: 'xx.none',
        }),
      ),
    ).toContain(
      'Clock xx.ct.decision names extension pool xx.none, which the pack does not declare.',
    ))
  it('refuses a pool declared twice', () =>
    expect(
      issuesOf(
        withManifestField(XX_EXTENSION_POOL.manifest, {
          extensionPools: [pool, pool],
        }),
      ),
    ).toContain('Extension pool xx.ct_pool is declared twice.'))
})
