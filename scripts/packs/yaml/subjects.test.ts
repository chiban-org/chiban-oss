import { describe, expect, it } from 'vitest'
import { locateSubject } from './subjects'

const twice = (key: string) => [{ key }, { key }]

const WIDE = {
  manifest: {
    rules: [
      { key: 'xx.decision', version: 1 },
      { key: 'xx.notice', version: 1 },
      { key: 'xx.decision', version: 1 },
    ],
    classifications: [{ key: 'xx.variance' }],
    lifecycles: [
      {
        key: 'xx.permit',
        version: 1,
        states: [{ key: 'submitted' }],
        transitions: [{ key: 'file' }, { key: 'issue' }],
      },
      { key: 'xx.permit', version: 1, states: [], transitions: [] },
    ],
    events: twice('xx.filed'),
    switches: twice('xx.direct'),
    lifecycleRoles: twice('clerk'),
    seatClasses: twice('member'),
    holdKinds: [{ key: 'xx.hold' }],
    linkKinds: [{ key: 'xx.link' }],
    clockGroups: [{ key: 'xx.group' }],
    vestingKinds: [{ key: 'xx.vest' }],
    authoritySlots: [{ key: 'xx.authority' }],
    orderingSlots: [{ key: 'xx.order' }],
    areaKinds: [{ key: 'xx.area' }],
    localOptions: {
      options: [{ key: 'xx.opt' }],
      townFacts: [],
      constraints: [{ option: 'xx.limited', fact: 'xx.size' }],
    },
    codeEditions: [{ key: 'xx.ibc' }],
    agencyRecipients: [{ key: 'clerk_office' }],
    disclosure: [{ caseKind: 'records' }, { caseKind: 'records' }],
    refunds: [{ key: 'xx.refund' }],
    escrowKinds: [{ key: 'xx.escrow' }],
    payableKinds: [{ kind: 'fee' }],
    extensionPools: [{ key: 'xx.pool' }],
    certificateKinds: [{ key: 'xx.cert' }],
    partyKinds: [{ key: 'xx.party' }],
  },
  appealRoutes: [{ key: 'xx.route' }],
}

const M = 'manifest'
const ROWS: readonly (readonly [string, readonly (string | number)[]])[] = [
  [
    'lifecycle xx.permit@1: transition issue names undeclared state nowhere',
    [M, 'lifecycles', 0, 'transitions', 1],
  ],
  [
    'Lifecycle xx.permit@1 move file times its notice by event xx.gone, which the pack does not declare.',
    [M, 'lifecycles', 0, 'transitions', 0],
  ],
  [
    'lifecycle xx.permit@1: state submitted is not terminal and has no way out',
    [M, 'lifecycles', 0, 'states', 0],
  ],
  [
    'lifecycle xx.permit@1: xx.final_approval is awaited, so a move of the project lifecycle must emit it',
    [M, 'lifecycles', 0],
  ],
  [
    'lifecycle xx.permit@1 uses clock xx.decision, which classification xx.variance does not bind',
    [M, 'lifecycles', 0],
  ],
  ['Lifecycle xx.permit@1 extends a clock twice', [M, 'lifecycles', 0]],
  [
    'transition issue: instanceField due is not a required field of the move',
    [M, 'lifecycles', 0, 'transitions', 1],
  ],
  [
    'classification xx.variance: names both lifecycleKey and lifecycleBy',
    [M, 'classifications', 0],
  ],
  ['classification xx.variance names undeclared lifecycle xx.gone', [M, 'classifications', 0]],
  ['holdKind xx.hold: pausesClocks names xx.gone, which is not a clock rule', [M, 'holdKinds', 0]],
  ['linkKind xx.link: shape child needs from permit and to any case kind', [M, 'linkKinds', 0]],
  ['clockGroup xx.group: rule xx.notice is not a clock rule', [M, 'clockGroups', 0]],
  ['vestingKind xx.vest: names no clock', [M, 'vestingKinds', 0]],
  [
    'authoritySlot xx.authority: boardTypes names zba, which is not a board type',
    [M, 'authoritySlots', 0],
  ],
  [
    'orderingSlot xx.order: linkKind xx.link is not a prerequisite link kind',
    [M, 'orderingSlots', 0],
  ],
  ['areaKind xx.area: caseKinds names parcel, which is not a case kind', [M, 'areaKinds', 0]],
  ['appealRoute xx.route: lifecycle xx.permit is not an appeal lifecycle', ['appealRoutes', 0]],
  ['appealRoute 0: does not parse', ['appealRoutes', 0]],
  ['clock xx.decision: an hours length needs startAt', [M, 'rules', 0]],
  ['clock xx.decision is satisfied by event xx.gone, which nothing emits', [M, 'rules', 0]],
  ['Clock xx.decision declares extension kinds but does not allow extension.', [M, 'rules', 0]],
  ['rule xx.notice: counting profile xx.fast is not declared', [M, 'rules', 1]],
  ['gate xx.notice appliesWhen names nothing', [M, 'rules', 1]],
  ['citation xx.notice offer xx.fine names undeclared local option xx.opt', [M, 'rules', 1]],
  ['proximity xx.notice recipient clerk is not a declared agency recipient', [M, 'rules', 1]],
  ['notice xx.notice: proofMethods outside the channel', [M, 'rules', 1]],
  ['event xx.filed is emitted by no transition', [M, 'events', 0]],
  ['Derived event xx.filed depends on itself.', [M, 'events', 0]],
  ['switch xx.direct must carry the pack prefix xx', [M, 'switches', 0]],
  ['lifecycle role clerk collides with a board type or reserved actor', [M, 'lifecycleRoles', 0]],
  ['local option xx.opt has no choices and no none label', [M, 'localOptions', 'options', 0]],
  ['constraint on xx.limited names unknown fact xx.size', [M, 'localOptions', 'constraints', 0]],
  ['constraint on xx.opt must be true or false, not maybe', [M, 'localOptions', 'options', 0]],
  [
    'code edition xx.ibc names classification xx.gone, which the pack does not declare',
    [M, 'codeEditions', 0],
  ],
  ['agency recipient clerk_office reuses an engine recipient role', [M, 'agencyRecipients', 0]],
  ['disclosure: records has two rules', [M, 'disclosure', 1]],
  ['disclosure records names event xx.gone', [M, 'disclosure', 0]],
  ['Refund xx.refund names clock xx.gone, which the pack does not declare.', [M, 'refunds', 0]],
  [
    'Escrow kind xx.escrow holds with xx.gone, which the pack does not declare.',
    [M, 'escrowKinds', 0],
  ],
  ['Payable kind fee is declared twice.', [M, 'payableKinds', 0]],
  ['Extension pool xx.pool is declared twice.', [M, 'extensionPools', 0]],
  ['Certificate kind xx.cert is declared twice.', [M, 'certificateKinds', 0]],
  ['party kind xx.party is declared twice', [M, 'partyKinds', 0]],
  ['duplicate rule xx.decision@1', [M, 'rules', 2]],
  ['duplicate event xx.filed', [M, 'events', 1]],
  ['duplicate switch xx.direct', [M, 'switches', 1]],
  ['duplicate lifecycle xx.permit@1', [M, 'lifecycles', 1]],
  ['duplicate lifecycle role clerk', [M, 'lifecycleRoles', 1]],
  ['duplicate seat class member', [M, 'seatClasses', 1]],
]

describe('SUBJECTS', () => {
  it.each(ROWS)('%s', (message, path) => expect(locateSubject(message, WIDE)).toEqual(path))
  it('finds no subject for a message about a key the pack lacks', () =>
    expect(locateSubject('unknown notice rule xx.gone', WIDE)).toBeNull())
  it('finds no subject for an item that is not there', () =>
    expect(
      locateSubject('holdKind xx.gone: pausesClocks names x, which is not a clock rule', WIDE),
    ).toBeNull())
})
