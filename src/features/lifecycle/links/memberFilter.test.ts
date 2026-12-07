import { describe, expect, it } from 'vitest'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'
import { type MemberView, memberFits } from './memberFilter'

const d = (s: string) => s as CivilDate

function factsOf(over: Partial<CaseFactContext> = {}): CaseFactContext {
  return {
    facts: { classification: null, dwellingUnits: null, afterTheFact: false, outcome: 'approved' },
    events: [],
    clocks: [{ ruleKey: 'xx.member.decision', status: 'running', currentDue: d('2027-06-01') }],
    switches: {},
    today: d('2027-05-01'),
    moveOn: null,
    links: [],
    holds: [],
    ...over,
  }
}

const member: MemberView = {
  kind: 'application',
  classification: 'xx.board_variance',
  category: 'decided',
  filedOn: d('2027-03-02'),
  facts: factsOf(),
}

const anchors = { sourceOn: d('2027-04-01'), linkOn: d('2027-03-02') }
const APPLICATIONS: MemberFilter = { caseKinds: ['application'] }

function fits(filter: Partial<MemberFilter>, view: Partial<MemberView> = {}): boolean {
  return memberFits({ ...member, ...view }, { ...APPLICATIONS, ...filter }, anchors)
}

describe('a member filter', () => {
  it('matches on the case kind', () => {
    expect(fits({ caseKinds: ['application'] })).toBe(true)
    expect(fits({ caseKinds: ['town_case'] })).toBe(false)
  })

  it('matches on the classification', () => {
    expect(fits({ classifications: ['xx.board_variance'] })).toBe(true)
    expect(fits({ classifications: ['xx.building_permit'] })).toBe(false)
  })

  it('matches on the state category', () => {
    expect(fits({ inCategory: ['decided', 'active'] })).toBe(true)
    expect(fits({ inCategory: ['open'] })).toBe(false)
  })

  it('matches a member filed before the source event', () => {
    expect(fits({ filed: { before: 'source_event' } })).toBe(true)
    expect(fits({ filed: { before: 'source_event' } }, { filedOn: d('2027-04-01') })).toBe(false)
  })

  it('matches a member filed on or after the link', () => {
    expect(fits({ filed: { after: 'link' } })).toBe(true)
    expect(fits({ filed: { after: 'link' } }, { filedOn: d('2027-03-01') })).toBe(false)
  })

  it('matches a member with one of the named clocks running', () => {
    expect(fits({ clockRunning: ['xx.other', 'xx.member.decision'] })).toBe(true)
    const met = factsOf({
      clocks: [{ ruleKey: 'xx.member.decision', status: 'met', currentDue: d('2027-06-01') }],
    })
    expect(fits({ clockRunning: ['xx.member.decision'] }, { facts: met })).toBe(false)
  })

  it('matches on a condition held by the member itself', () => {
    const approved = { qualifies: { fact: 'outcome' as const, in: ['approved' as const] } }
    expect(fits(approved)).toBe(true)
    const denied = factsOf({
      facts: { classification: null, dwellingUnits: null, afterTheFact: false, outcome: 'denied' },
    })
    expect(fits(approved, { facts: denied })).toBe(false)
  })

  it('never matches a case that is not filed', () => {
    expect(fits({}, { filedOn: null })).toBe(false)
  })
})
