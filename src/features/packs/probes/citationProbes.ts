import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { CivilOffenseLabel } from '@/components/citations/CivilOffenseLabel'
import {
  citationClocks,
  citationTexts,
  civilOffenseConfirmation,
  offeredServiceMethods,
  offersOpenUnder,
  responseLength,
} from '@/features/citations/citationRule'
import type {
  CitationRule,
  ClockRule,
  LocalOptionsDeclaration,
  LocalOptionValues,
  OnOffOption,
  PackRule,
} from '@/features/packs/schema'
import { attempt, type FieldProbe, packWith, probe } from './probe'
import { ruleProbes } from './ruleProbes'

const PROBE_ACT = 'https://laws.example/probe-code-board'
const NO_GATES = { classifications: [], provisionKinds: [] }
const REGIME = 'probe.regime'
const PROBE_SOURCE = { label: 'Probe act', url: null }

function onOff(key: string): OnOffOption {
  return {
    kind: 'on_off',
    key,
    label: key,
    citation: PROBE_SOURCE,
    default: false,
    gates: NO_GATES,
  }
}

const DECL: LocalOptionsDeclaration = {
  options: [
    onOff('probe.board'),
    onOff('probe.days'),
    onOff('probe.off'),
    {
      kind: 'choice',
      key: REGIME,
      label: REGIME,
      citation: PROBE_SOURCE,
      choices: [
        { key: 'a', label: 'A' },
        { key: 'b', label: 'B' },
      ],
      none: null,
      default: 'a',
      gates: NO_GATES,
    },
  ],
  townFacts: [],
  constraints: [],
}

const ON: LocalOptionValues = { 'probe.board': true, 'probe.days': true, [REGIME]: 'a' }

function probeClock(key: string, fields: Partial<ClockRule>): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label: key,
    citation: { label: 'Probe act', url: PROBE_ACT },
    clockType: 'action_due',
    whose: 'third_party',
    startEvent: 'citation_issued',
    length: { unit: 'days', value: 7 },
    direction: 'after',
    consequence: { kind: 'enforcement_step_opens', text: 'A final order follows.' },
    extension: { allowed: false, note: 'None.' },
    waivable: false,
    overridePolicy: { policy: 'fixed' },
    ...fields,
  }
}

const PROBE_CLOCKS: PackRule[] = [
  probeClock('probe.citation_response', {}),
  probeClock('probe.citation_notice', {
    clockType: 'notice_lead',
    startEvent: 'citation_hearing_scheduled',
    direction: 'before',
  }),
  probeClock('probe.citation_appeal', {
    clockType: 'filing_window',
    startEvent: 'final_order_entered',
    length: { unit: 'days', value: 30 },
  }),
]

const PROBE_CITATION: CitationRule = {
  kind: 'citation',
  key: 'probe.citation',
  version: 1,
  label: 'Probe citation',
  citation: { label: 'Probe act', url: PROBE_ACT },
  offers: [
    {
      key: 'ordinance',
      label: 'Ordinances',
      provisionKinds: ['other_local_ordinance'],
      when: [{ option: 'probe.board', is: true }],
    },
    {
      key: 'zoning',
      label: 'Zoning',
      provisionKinds: ['zoning_ordinance'],
      when: [{ option: REGIME, in: ['a'] }],
    },
  ],
  responseRuleKey: 'probe.citation_response',
  responseBusinessDaysWhen: { option: 'probe.days', is: true },
  hearingNoticeRuleKey: 'probe.citation_notice',
  appealRuleKey: 'probe.citation_appeal',
  serviceMethods: ['personal', 'first_class_mail'],
  civilOffenseCitation: { label: 'Probe act 2', url: PROBE_ACT },
  texts: { waiver: 'Waived.', defaultOrder: 'Final.', appealRights: 'Appeal.' },
  overridePolicy: { policy: 'fixed' },
}

function observeCitation(rule: CitationRule): unknown {
  const pack = packWith(PROBE_CLOCKS)
  const clocks = attempt(() => citationClocks(pack, rule))
  return {
    offers: offersOpenUnder(rule, ON, DECL).map((o) => [o.key, o.label, o.provisionKinds]),
    clocks:
      clocks === 'throws'
        ? clocks
        : [clocks.response.key, clocks.hearingNotice.key, clocks.appeal.key],
    length: attempt(() => responseLength(rule, citationClocks(pack, rule).response, ON, DECL)),
    methods: offeredServiceMethods(rule),
    texts: citationTexts(rule),
    confirmation: civilOffenseConfirmation(rule),
    confirmationLabel: renderToStaticMarkup(
      createElement(CivilOffenseLabel, { citation: rule.civilOffenseCitation }),
    ),
  }
}

function citationProbe(
  mutate: (r: CitationRule) => CitationRule,
  prepare?: (r: CitationRule) => CitationRule,
): FieldProbe {
  return probe<CitationRule>({
    base: () => PROBE_CITATION,
    ...(prepare === undefined ? {} : { prepare }),
    mutate,
    observe: observeCitation,
  })
}

type Offer = CitationRule['offers'][number]

function mapOffer(r: CitationRule, index: number, change: (o: Offer) => Offer): CitationRule {
  return { ...r, offers: r.offers.map((o, i) => (i === index ? change(o) : o)) }
}

export function citationProbes(): Record<string, FieldProbe> {
  return {
    ...ruleProbes('citation', 'probe.citation', ['policy'], () => PROBE_CITATION),
    'citation.offers.key': citationProbe((r) => mapOffer(r, 0, (o) => ({ ...o, key: 'other' }))),
    'citation.offers.label': citationProbe((r) =>
      mapOffer(r, 0, (o) => ({ ...o, label: 'Changed' })),
    ),
    'citation.offers.provisionKinds': citationProbe((r) =>
      mapOffer(r, 0, (o) => ({ ...o, provisionKinds: ['permit_condition'] })),
    ),
    'citation.offers.when': citationProbe((r) =>
      mapOffer(r, 0, (o) => ({ ...o, when: [{ option: 'probe.off', is: true }] })),
    ),
    'citation.responseRuleKey': citationProbe((r) => ({
      ...r,
      responseRuleKey: 'probe.citation_appeal',
    })),
    'citation.responseBusinessDaysWhen.option': citationProbe((r) => ({
      ...r,
      responseBusinessDaysWhen: { option: 'probe.off', is: true },
    })),
    'citation.responseBusinessDaysWhen.is': citationProbe((r) => ({
      ...r,
      responseBusinessDaysWhen: { option: 'probe.days', is: false },
    })),
    'citation.responseBusinessDaysWhen.in': citationProbe(
      (r) => ({ ...r, responseBusinessDaysWhen: { option: REGIME, in: ['b'] } }),
      (r) => ({ ...r, responseBusinessDaysWhen: { option: REGIME, in: ['a'] } }),
    ),
    'citation.hearingNoticeRuleKey': citationProbe((r) => ({
      ...r,
      hearingNoticeRuleKey: 'probe.missing',
    })),
    'citation.appealRuleKey': citationProbe((r) => ({ ...r, appealRuleKey: 'probe.missing' })),
    'citation.serviceMethods': citationProbe((r) => ({ ...r, serviceMethods: ['personal'] })),
    'citation.civilOffenseCitation.label': citationProbe((r) => ({
      ...r,
      civilOffenseCitation: { ...r.civilOffenseCitation, label: 'Changed act' },
    })),
    'citation.civilOffenseCitation.url': citationProbe((r) => ({
      ...r,
      civilOffenseCitation: { ...r.civilOffenseCitation, url: 'https://laws.example/changed' },
    })),
    'citation.texts.waiver': citationProbe((r) => ({
      ...r,
      texts: { ...r.texts, waiver: 'Changed.' },
    })),
    'citation.texts.defaultOrder': citationProbe((r) => ({
      ...r,
      texts: { ...r.texts, defaultOrder: 'Changed.' },
    })),
    'citation.texts.appealRights': citationProbe((r) => ({
      ...r,
      texts: { ...r.texts, appealRights: 'Changed.' },
    })),
  }
}
