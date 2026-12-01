import { describe, expect, it } from 'vitest'
import { localOptionManifestIssues } from '@/features/packs/localOptionChecks'
import { packById } from '@/features/packs/registry'
import type {
  ChoiceOption,
  GateRule,
  LocalOptionCondition,
  LocalOptionsDeclaration,
} from '@/features/packs/schema'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import {
  XX_CODE_OPTION,
  XX_HOUSEHOLDS_CONSTRAINT,
  XX_LOCAL_OPTIONS,
  XX_PERMITS_OPTION,
} from '@/test/packs/xx/localOptions'
import { XX_NO_BUILDING } from '@/test/packs/xx/variants'

function withDeclaration(localOptions: LocalOptionsDeclaration) {
  return { ...XX_PACK.manifest, localOptions }
}

function withCode(patch: Partial<ChoiceOption>) {
  return withDeclaration({
    ...XX_LOCAL_OPTIONS,
    options: [XX_PERMITS_OPTION, { ...XX_CODE_OPTION, ...patch }],
  })
}

function issuesForGate(appliesWhen: LocalOptionCondition): string[] {
  const gate: GateRule = {
    kind: 'gate',
    key: 'xx.g',
    version: 1,
    label: 'Gate',
    citation: { label: 'Vellmora Permit Act 14', url: null },
    gateKind: 'statutory',
    appliesTo: ['issued'],
    overridePolicy: { policy: 'fixed' },
    appliesWhen,
  }
  return localOptionManifestIssues({
    ...XX_PACK.manifest,
    rules: [...XX_PACK.manifest.rules, gate],
  })
}

describe('local option declarations', () => {
  it('accepts the New Hampshire, Maine and Vellmora declarations', () => {
    expect(localOptionManifestIssues(packById('nh').manifest)).toEqual([])
    expect(localOptionManifestIssues(packById('me').manifest)).toEqual([])
    expect(localOptionManifestIssues(XX_PACK.manifest)).toEqual([])
    expect(localOptionManifestIssues(XX_NO_BUILDING.manifest)).toEqual([])
  })

  it('refuses a choice default that is not one of its choices', () => {
    expect(localOptionManifestIssues(withCode({ default: 'xx.code.z' }))).toEqual([
      'local option xx.code default xx.code.z is not one of its choices',
    ])
  })

  it('refuses a null default on a choice with no none label', () => {
    expect(localOptionManifestIssues(withCode({ default: null, none: null }))).toEqual([
      'local option xx.code has a null default and no none label',
    ])
  })

  it('refuses a choice with no choices and no none label', () => {
    expect(localOptionManifestIssues(withCode({ choices: [], none: null, default: null }))).toEqual(
      ['local option xx.code has no choices and no none label'],
    )
  })

  it('refuses a duplicate option key and a duplicate fact key', () => {
    expect(
      localOptionManifestIssues(
        withDeclaration({
          ...XX_LOCAL_OPTIONS,
          options: [XX_PERMITS_OPTION, XX_CODE_OPTION, { ...XX_CODE_OPTION, label: 'Again' }],
          townFacts: [...XX_LOCAL_OPTIONS.townFacts, { key: 'xx.households', label: 'Homes' }],
        }),
      ),
    ).toEqual([
      'local option xx.code is declared twice',
      'town fact xx.households is declared twice',
    ])
  })

  it('refuses a gated classification the pack does not have', () => {
    expect(
      localOptionManifestIssues(
        withDeclaration({
          ...XX_LOCAL_OPTIONS,
          options: [
            { ...XX_PERMITS_OPTION, gates: { classifications: ['xx.nope'], provisionKinds: [] } },
            XX_CODE_OPTION,
          ],
        }),
      ),
    ).toEqual(['local option xx.permits_issued gates unknown classification xx.nope'])
  })

  it('refuses a constraint on an unknown fact or option, or with a value of the wrong kind', () => {
    const constraint = XX_HOUSEHOLDS_CONSTRAINT
    expect(
      localOptionManifestIssues(
        withDeclaration({
          ...XX_LOCAL_OPTIONS,
          constraints: [
            { ...constraint, fact: 'xx.nope' },
            { ...constraint, option: 'xx.nope' },
            { ...constraint, mustBe: true },
            { ...constraint, mustBe: 'xx.code.z' },
            { ...constraint, option: 'xx.permits_issued', mustBe: 'xx.code.b' },
          ],
        }),
      ),
    ).toEqual([
      'constraint on xx.code names unknown fact xx.nope',
      'constraint names unknown option xx.nope',
      'constraint on xx.code must name one of its choices, not true',
      'constraint on xx.code must name one of its choices, not xx.code.z',
      'constraint on xx.permits_issued must be true or false, not xx.code.b',
    ])
  })

  it('makes the manifest schema fail on any of these', () => {
    expect(PackManifestSchema.safeParse(withCode({ default: 'xx.code.z' })).success).toBe(false)
  })

  it('refuses a gate condition on an unknown option, the wrong form, or a value that is not a choice', () => {
    expect(issuesForGate({ option: 'xx.nope', is: true })).toEqual([
      'gate xx.g appliesWhen names unknown option xx.nope',
    ])
    expect(issuesForGate({ option: 'xx.code', is: true })).toEqual([
      'gate xx.g appliesWhen uses is on choice option xx.code',
    ])
    expect(issuesForGate({ option: 'xx.permits_issued', in: ['xx.code.a'] })).toEqual([
      'gate xx.g appliesWhen uses in on on_off option xx.permits_issued',
    ])
    expect(issuesForGate({ option: 'xx.code', in: ['xx.code.z'] })).toEqual([
      'gate xx.g appliesWhen value xx.code.z is not a choice of xx.code',
    ])
    expect(issuesForGate({ option: 'xx.code', in: ['xx.code.b'] })).toEqual([])
  })
})
