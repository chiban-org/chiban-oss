import { describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import type { StatePack } from '@/features/packs/schema'
import { dataOf, valueImports } from '@/test/packSource'
import { XX_PACK } from '@/test/packs/xx'
import { STATE_PACK_MEMBERS } from './members'
import type { PackCode } from './packCode'
import { sourceOf } from './sourceOf'
import { sourceReferenceIssues, statePackFrom } from './statePackFrom'

const CODE: PackCode = { holidays: { 'xx.holidays': XX_PACK.holidays }, remediations: {} }
const SOURCE = sourceOf(XX_PACK, CODE, {})
const BUILT = statePackFrom(SOURCE, CODE)
const TRANSITION = {
  id: 'xx.t1',
  ruleKey: 'xx.bp.decision',
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch' as const,
  reason: 'Vellmora amended the act',
}

describe('the pack built from its source', () => {
  it('builds the xx pack back from its source', () =>
    expect(dataOf(BUILT)).toStrictEqual(dataOf(XX_PACK)))

  it('keeps the holidays function', () => expect(BUILT.holidays).toBe(XX_PACK.holidays))

  it('keeps area rules as the manifest rule objects', () =>
    expect(BUILT.ruleAreas[0]?.rules[0]).toBe(BUILT.manifest.rules[0]))

  it('names an unknown holidays key', () =>
    expect(sourceReferenceIssues({ ...SOURCE, holidays: 'xx.no_such' }, CODE)).toEqual([
      { path: ['holidays'], message: 'no holidays function xx.no_such' },
    ]))

  it('names an unknown rule reference', () =>
    expect(
      sourceReferenceIssues(
        { ...SOURCE, ruleAreas: [{ title: 'All rules', rules: ['xx.missing@1'] }] },
        CODE,
      ),
    ).toEqual([{ path: ['ruleAreas', 0, 'rules', 0], message: 'no rule xx.missing@1' }]))

  it('names an unknown remediation', () =>
    expect(
      sourceReferenceIssues(
        { ...SOURCE, ruleTransitions: [{ ...TRANSITION, remediation: 'xx.no_fix' }] },
        CODE,
      ),
    ).toEqual([
      { path: ['ruleTransitions', 0, 'remediation'], message: 'no remediation xx.no_fix' },
    ]))

  it('throws PACK_INVALID when a key does not resolve', () =>
    expect(() => statePackFrom({ ...SOURCE, holidays: 'xx.no_such' }, CODE)).toThrowError(
      expect.objectContaining({
        id: ErrorIds.PACK_INVALID,
        context: { issues: ['holidays: no holidays function xx.no_such'] },
      }),
    ))

  it('builds the default license type from the map', () => {
    const pack = statePackFrom(
      { ...SOURCE, defaultLicenseTypes: { EL: 'Vellmora electrician' } },
      CODE,
    )
    expect([pack.defaultLicenseType('EL'), pack.defaultLicenseType('ZZ')]).toEqual([
      'Vellmora electrician',
      null,
    ])
  })

  it('writes classification keys only when they differ', () => {
    expect('classificationKeys' in SOURCE).toBe(false)
    const reversed = { ...XX_PACK, classificationKeys: [...XX_PACK.classificationKeys].reverse() }
    expect(sourceOf(reversed, CODE, {}).classificationKeys).toEqual(reversed.classificationKeys)
  })

  it('writes no derived member', () =>
    expect(
      Object.keys(SOURCE).filter((k) => STATE_PACK_MEMBERS[k as keyof StatePack] === 'derived'),
    ).toEqual([]))

  it('writes every source and code member', () =>
    expect(
      Object.entries(STATE_PACK_MEMBERS).filter(
        ([k, kind]) => kind !== 'derived' && !(k in SOURCE) && k in XX_PACK,
      ),
    ).toEqual([]))

  it('imports no value from a schema module', () =>
    expect(valueImports('src/features/packs/source/statePackFrom.ts')).toEqual([
      '@/constants/errorIds',
    ]))
})
