import { describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import { assemblePack } from './assemble'
import { DEFAULTED_KEY } from './keyDrift'
import type { TreePath } from './positions'
import type { Located, Provenance } from './provenance'
import { formatIssues, packInvalid } from './sourceIssues'
import { locateSubject } from './subjects'

const TREE = {
  manifest: {
    lifecycles: [
      {
        key: 'xx.permit',
        version: 1,
        states: [{ key: 'submitted' }],
        transitions: [{ key: 'file' }, { key: 'issue' }],
      },
    ],
    classifications: [{ key: 'xx.board_variance' }],
  },
}

const ANSWERS: ReadonlyMap<string, Located> = new Map([
  [
    'value manifest.classifications.0.key',
    { file: 'packs/xx/classifications.yaml', line: 1, col: 8 },
  ],
  [
    'value manifest.lifecycles.0.transitions.1',
    { file: 'packs/xx/lifecycles/permit.yaml', line: 12, col: 3 },
  ],
  [
    'key manifest.classifications.0.lifecyclekey',
    { file: 'packs/xx/classifications.yaml', line: 2, col: 3 },
  ],
])
const FIXED_PROVENANCE: Provenance = {
  locate: (path: TreePath, as) => ANSWERS.get(`${as} ${path.join('.')}`) ?? null,
}

describe('locateSubject', () => {
  it('finds the transition a lifecycle issue names', () =>
    expect(
      locateSubject('lifecycle xx.permit@1: transition issue names undeclared state nowhere', TREE),
    ).toEqual(['manifest', 'lifecycles', 0, 'transitions', 1]))
  it('finds the state a lifecycle issue names', () =>
    expect(
      locateSubject(
        'lifecycle xx.permit@1: state submitted is not terminal and has no way out',
        TREE,
      ),
    ).toEqual(['manifest', 'lifecycles', 0, 'states', 0]))
  it('finds a classification', () =>
    expect(
      locateSubject(
        'classification xx.board_variance: names both lifecycleKey and lifecycleBy',
        TREE,
      ),
    ).toEqual(['manifest', 'classifications', 0]))
  it('falls back to the lifecycle when the transition is not there', () =>
    expect(
      locateSubject('lifecycle xx.permit@1: transition gone names undeclared state x', TREE),
    ).toEqual(['manifest', 'lifecycles', 0]))
  it('returns null with no known subject', () =>
    expect(locateSubject('unknown mandatory rule xx.gone', TREE)).toBeNull())
})

describe('formatIssues', () => {
  it('writes a located issue, a found subject and the pack folder', () =>
    expect(
      formatIssues('packs/xx', FIXED_PROVENANCE, TREE, [
        { path: ['manifest', 'classifications', 0, 'key'], message: 'Too small' },
        {
          path: [],
          message: 'lifecycle xx.permit@1: transition issue names undeclared state nowhere',
        },
        { path: [], message: 'unknown mandatory rule xx.gone' },
        { path: ['manifest', 'classifications', 0, 'lifecyclekey'], message: 'unknown key' },
      ]),
    ).toEqual([
      'packs/xx/classifications.yaml:1:8 manifest.classifications.0.key: Too small',
      'packs/xx/lifecycles/permit.yaml:12:3 lifecycle xx.permit@1: transition issue names undeclared state nowhere',
      'packs/xx: unknown mandatory rule xx.gone',
      'packs/xx/classifications.yaml:2:3 manifest.classifications.0.lifecyclekey: unknown key',
    ]))
  it('places a missing defaulted key at its parent', () => {
    const assembled = assemblePack(
      'packs/xx',
      new Map([
        ['pack.yaml', 'files:\n  manifest.classifications: [classifications.yaml]\n'],
        ['classifications.yaml', '- key: xx.board_variance\n  label: Variance\n'],
      ]),
    )
    if (!assembled.ok) throw new Error(assembled.issues.join('\n'))
    expect(
      formatIssues('packs/xx', assembled.provenance, assembled.tree, [
        { path: ['manifest', 'classifications', 0, 'hearing'], message: DEFAULTED_KEY },
      ]),
    ).toEqual([
      'packs/xx/classifications.yaml:1:3 manifest.classifications.0.hearing: missing; the contract defaults it, so the pack writes it',
    ])
  })
  it('names the pack folder when a path cannot be located', () =>
    expect(
      formatIssues('packs/xx', FIXED_PROVENANCE, TREE, [{ path: ['labels'], message: 'Required' }]),
    ).toEqual(['packs/xx: labels: Required']))
})

describe('packInvalid', () => {
  it('fails as a bad manifest does', () =>
    expect(packInvalid(['packs/xx: unknown mandatory rule xx.gone'])).toMatchObject({
      id: ErrorIds.PACK_INVALID,
      message: 'The jurisdiction pack failed its schema',
      context: { issues: ['packs/xx: unknown mandatory rule xx.gone'] },
    }))
})
