import { PACK_CODE as NH_CODE } from '@packs/nh/code'
import { describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'
import { issuesOf, loadStatePack } from './statePackFiles.fixtures'

describe('the state packs as the generator loads them', () => {
  it.each(['nh', 'me', 'ky'] as const)('%s loads', async (id) =>
    expect(issuesOf(await loadStatePack(id))).toEqual([]))

  it('refuses abutter params missing the key the strategy reads', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'abutters/params.yaml': (t) =>
            t.replace('key: nh.abutters.adjacency_projection', 'key: nh.abutters.typo'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/abutters\/params\.yaml:\d+:\d+ manifest\.abutterParams: no abutter params nh\.abutters\.adjacency_projection$/,
      ),
    ]))

  it('refuses a classification key the manifest does not declare', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'pack.yaml': (t) =>
            t.replace('  - nh.local_permit_other\n', '  - nh.local_permit_other\n  - nh.typo\n'),
          'starters/electrical.yaml': (t) =>
            t.replace('classification: nh.trade_permit', 'classification: nh.typo'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/pack\.yaml:\d+:\d+ classificationKeys\.15: no classification nh\.typo in manifest\.classifications$/,
      ),
    ]))

  it('refuses a starter naming a form it does not supply', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'starters/electrical.yaml': (t) =>
            t.replace('formKey: el-form', 'formKey: misspelled-form'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/starters\/electrical\.yaml:\d+:\d+ starters\.1\.applicationType\.formKey: names misspelled-form; the starter supplies el-form$/,
      ),
    ]))

  it('refuses a default license for no starter application type', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'starters/electrical.yaml': (t) => t.replace('    key: EL\n', '    key: ELEC\n'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/defaultLicenseTypes\.yaml:\d+:\d+ defaultLicenseTypes\.EL: no starter has application type EL$/,
      ),
    ]))

  it('refuses a code key that is not a function', async () =>
    expect(
      issuesOf(
        await loadStatePack(
          'nh',
          {},
          {
            ...NH_CODE,
            holidays: { 'nh.legal_holidays': 'closed' as unknown as () => [] },
          },
        ),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/pack\.yaml:\d+:\d+ holidays: nh\.legal_holidays is not a function$/,
      ),
    ]))

  it('refuses an unknown key nested in action parameters', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'lifecycles/permit.yaml': (t) =>
            t.replace(
              '      action:\n        type: staff_action\n      actors: [official]\n',
              '      action:\n        type: staff_action\n        extraFields:\n          - key: count\n            label: Count\n            type: integer\n            required: false\n            validation:\n              minimum: 10\n      actors: [official]\n',
            ),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/lifecycles\/permit\.yaml:50:15 manifest\.lifecycles\.\d+\.transitions\.\d+\.action\.extraFields\.0\.validation\.minimum: unknown key$/,
      ),
    ]))

  it('reports a null vote threshold at its line', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'lifecycles/boards.yaml': (t) =>
            t.replace(
              '        outcomes: [accepted]\n        uncounted: true\n',
              '        outcomes: [accepted]\n        uncounted: true\n        thresholds: [null]\n',
            ),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/lifecycles\/boards\.yaml:48:\d+ lifecycle nh\.planning_board@1: transition accept action body_vote params are invalid at thresholds\.0$/,
      ),
    ]))

  it('locates a transition issue in the lifecycle that has it', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'lifecycles/boards.yaml': (t) =>
            t.replace(
              '    - key: issue\n      label: Issue\n',
              '    - key: issue\n      instanceField: missing\n      label: Issue\n',
            ),
        }),
      ),
    ).toEqual([
      'packs/nh/lifecycles/boards.yaml:114:7 transition issue: instanceField missing is not a required field of the move',
    ]))

  it('reports a bad rule scalar at its own line', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'rules/building.yaml': (t) => t.replace('otherwise: 30', 'otherwise: banana'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/rules\/building\.yaml:22:\d+ manifest\.rules\.0\.length\.otherwise: /,
      ),
    ]))

  it('names an emptied file, not pack.yaml', async () =>
    expect(issuesOf(await loadStatePack('nh', { 'counting.yaml': () => '' }))).toEqual([
      'packs/nh/counting.yaml:1:1 counting: Invalid input: expected object, received null',
    ]))

  it.each([
    ['a non-list thresholds', '        thresholds: 5\n'],
    ['a null extraterritorialVotes', '        extraterritorialVotes: null\n'],
    ['a null condition in a threshold', '        thresholds:\n          - when: [null]\n'],
  ])('reports %s as a pack issue', async (_name, line) =>
    expect(
      await loadStatePack('nh', {
        'lifecycles/boards.yaml': (t) =>
          t.replace(
            '        outcomes: [accepted]\n        uncounted: true\n',
            `        outcomes: [accepted]\n        uncounted: true\n${line}`,
          ),
      }),
    ).toMatchObject({ ok: false, error: { id: ErrorIds.PACK_INVALID } }))
})
