import { afterEach, describe, expect, it } from 'vitest'
import { factLinkOf } from '@/features/lifecycle/links/linkedFact'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LinkKind } from '@/features/packs/schema'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { XX_CONDITION_GATE } from '@/test/packs/xx/conditionGate'
import type { CaseFactContext, CaseFactLink } from './caseFacts'
import { describeUnmet } from './describeUnmet'
import { evaluateCondition, factContextOf } from './evaluate'

const base = factContextOf({ classification: 'residential', dwellingUnits: 1, afterTheFact: false })

function link(patch: Partial<CaseFactLink>): CaseFactLink {
  return {
    kind: 'xx.relies_on',
    direction: 'outgoing',
    endedOn: null,
    targetTransition: null,
    otherState: 'filed',
    otherCategory: 'open',
    otherEvents: [],
    ...patch,
  }
}

const COURT_PETITION: LinkKind = {
  key: 'court_petition',
  label: 'Court petition',
  from: 'appeal',
  to: 'application',
  targetsMove: true,
}

const ctx = (patch: Partial<CaseFactContext>): CaseFactContext => ({ ...base, ...patch })

type Linked = Extract<FactCondition, { fact: 'linked' }>

const NOT_READY: Linked = {
  fact: 'linked',
  link: 'xx.relies_on',
  quantifier: 'none',
  match: { direction: 'outgoing', inCategory: ['open'] },
}

afterEach(() => setActivePackForTest(null))

describe('phase 4 facts', () => {
  it('matches a linked case by its link shape', () => {
    const shaped = ctx({ links: [link({ shape: 'prerequisite' })] })
    const condition = (shape: 'prerequisite' | 'child'): Linked => ({
      ...NOT_READY,
      quantifier: 'any',
      match: { ...NOT_READY.match, shape },
    })
    expect(evaluateCondition(shaped, condition('prerequisite'))).toBe(true)
    expect(evaluateCondition(shaped, condition('child'))).toBe(false)
  })

  it('matches a linked case that qualifies on its own facts', () => {
    const recorded = ctx({
      links: [
        link({
          otherFacts: ctx({
            events: [{ key: 'xx.recorded', seq: 1, effectiveOn: '2027-04-01' as never }],
          }),
        }),
      ],
    })
    const qualifies = (occurred: boolean) =>
      ({
        ...NOT_READY,
        quantifier: 'any',
        match: {
          direction: 'outgoing',
          qualifies: { fact: 'event', event: 'xx.recorded', occurred },
        },
      }) as const
    expect(evaluateCondition(recorded, qualifies(true))).toBe(true)
    expect(evaluateCondition(recorded, qualifies(false))).toBe(false)
  })

  it('refuses a qualifying or shaped match on a link whose other case the loader did not read', () => {
    const petition = factLinkOf(
      {
        id: '00000000-0000-4000-8000-000000000001',
        linkKind: 'court_petition',
        fromKind: 'appeal',
        fromId: '00000000-0000-4000-8000-000000000002',
        toKind: 'application',
        toId: '00000000-0000-4000-8000-000000000003',
        targetTransitionId: null,
        createdOn: '2027-04-01',
        endedOn: null,
        createdAt: new Date('2027-04-01T16:00:00Z'),
      },
      { incoming: true, kind: COURT_PETITION, targetTransition: null },
      { row: null, events: [], number: null, facts: null },
    )
    const unread = ctx({ links: [petition] })
    const pending = (match: Linked['match']): Linked => ({
      fact: 'linked',
      link: 'court_petition',
      quantifier: 'any',
      match,
    })
    expect(() =>
      evaluateCondition(
        unread,
        pending({
          direction: 'incoming',
          qualifies: { fact: 'event', event: 'xx.recorded', occurred: true },
        }),
      ),
    ).toThrow('not loaded: qualifies')
    expect(() =>
      evaluateCondition(unread, pending({ direction: 'incoming', shape: 'child' })),
    ).toThrow('not loaded: shape')
  })

  it('writes one sentence per linked case from the link kind text, ordered by number', () => {
    setActivePackForTest(XX_CONDITION_GATE)
    const two = ctx({
      links: [link({ otherNumber: 'XX-2027-0002' }), link({ otherNumber: 'XX-2027-0001' })],
    })
    expect(describeUnmet(NOT_READY, two)).toBe(
      'Relies on XX-2027-0001, which is not ready. Relies on XX-2027-0002, which is not ready.',
    )
  })

  it('writes an identical sentence once', () => {
    setActivePackForTest(XX_CONDITION_GATE)
    const petition: Linked = {
      fact: 'linked',
      link: 'court_petition',
      quantifier: 'none',
      match: { direction: 'incoming', open: true },
    }
    const two = ctx({
      links: [
        link({ kind: 'court_petition', direction: 'incoming' }),
        link({ kind: 'court_petition', direction: 'incoming' }),
      ],
    })
    expect(describeUnmet(petition, two)).toBe(
      "A court petition is pending. Record the court's ruling first.",
    )
  })
})
