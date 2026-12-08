import type {
  CitationRule,
  ClockRule,
  LocalOptionValues,
  OnOffOption,
  StatePack,
} from '@/features/packs/schema'
import { XX_CITATION_LIFECYCLES, XX_CITATION_LINK_KINDS } from './citationLifecycle'
import { withCaseReopen } from './enforcementLifecycle'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_CODE_BOARD_TYPE = {
  key: 'code_board',
  function: 'enforcement',
  article: 'a',
  label: 'Vellmora Code Board',
  defaultShortName: 'Code Board',
  shortLabel: 'Code Board',
  abbreviation: 'VCB',
  description: 'Hears code citations.',
} as const

export const XX_WITH_CODE_BOARD: StatePack = xxPackWith({
  manifest: {
    boardTypes: [...XX_PACK.manifest.boardTypes, XX_CODE_BOARD_TYPE],
  },
})

export const XX_CITATION_RULE_KEY = 'xx.enf.citation'
const CODE_BOARD_ACT = 'https://laws.example/vellmora/code-board-act'
const NO_GATES = { classifications: [], provisionKinds: [] }

function codeBoardOption(key: string, label: string): OnOffOption {
  return {
    kind: 'on_off',
    key,
    label,
    citation: { label: 'Vellmora Code Board Act 1', url: CODE_BOARD_ACT },
    default: false,
    gates: NO_GATES,
  }
}

export const XX_CITATION_OPTIONS: OnOffOption[] = [
  codeBoardOption('xx.code_board', 'The town has a code board'),
  {
    ...codeBoardOption('xx.code_board_zoning', 'The code board hears zoning citations'),
    requires: { option: 'xx.code_board', is: true },
    help: 'Whether the code board may hear zoning citations is unsettled in Vellmora.',
  },
  codeBoardOption('xx.citation_business_days', 'Count the citation response in business days'),
]

const clockBase = {
  kind: 'clock',
  version: 1,
  extension: { allowed: false, note: 'The act provides no extension.' },
  waivable: false,
  overridePolicy: { policy: 'fixed' },
} as const

export const XX_CITATION_CLOCKS: ClockRule[] = [
  {
    ...clockBase,
    key: 'xx.enf.citation_response',
    label: 'Time to pay or contest a citation',
    citation: { label: 'Vellmora Code Board Act 5', url: CODE_BOARD_ACT },
    clockType: 'action_due',
    whose: 'third_party',
    startEvent: 'citation_issued',
    satisfiedBy: ['citation_responded'],
    length: {
      unit: 'days_or_business_days',
      value: 7,
      businessDaysWhen: { option: 'xx.citation_business_days', is: true },
    },
    direction: 'after',
    consequence: {
      kind: 'lifecycle_outcome',
      text: 'The citation becomes a final order and the appeal is waived.',
    },
  },
  {
    ...clockBase,
    key: 'xx.enf.citation_hearing_notice',
    label: 'Notice of a citation hearing',
    citation: { label: 'Vellmora Code Board Act 6', url: CODE_BOARD_ACT },
    clockType: 'notice_lead',
    whose: 'board',
    startEvent: 'citation_hearing_scheduled',
    length: { unit: 'days', value: 7 },
    direction: 'before',
    consequence: { kind: 'notice_defective', text: 'The hearing cannot go ahead on that date.' },
  },
  {
    ...clockBase,
    key: 'xx.enf.citation_appeal',
    label: 'Appeal of a final order',
    citation: { label: 'Vellmora Code Board Act 7', url: CODE_BOARD_ACT },
    clockType: 'filing_window',
    whose: 'third_party',
    startEvent: 'final_order_entered',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: { kind: 'appeal_untimely', text: 'A later appeal is untimely.' },
  },
]

export const XX_CITATION_RULE: CitationRule = {
  kind: 'citation',
  key: XX_CITATION_RULE_KEY,
  version: 1,
  label: 'Code board citation',
  citation: { label: 'Vellmora Code Board Act 4', url: CODE_BOARD_ACT },
  offers: [
    {
      key: 'ordinance',
      label: 'Local ordinances',
      provisionKinds: ['other_local_ordinance'],
      when: [{ option: 'xx.code_board', is: true }],
    },
    {
      key: 'zoning',
      label: 'Zoning',
      provisionKinds: ['zoning_ordinance', 'permit_condition', 'approved_plan', 'board_decision'],
      when: [
        { option: 'xx.code_board', is: true },
        { option: 'xx.code_board_zoning', is: true },
      ],
    },
  ],
  responseRuleKey: 'xx.enf.citation_response',
  hearingNoticeRuleKey: 'xx.enf.citation_hearing_notice',
  appealRuleKey: 'xx.enf.citation_appeal',
  serviceMethods: ['personal', 'adult_on_premises', 'first_class_mail', 'posting'],
  civilOffenseCitation: { label: 'Vellmora Code Board Act 2', url: CODE_BOARD_ACT },
  texts: {
    waiver: 'Not paying or contesting in time waives the hearing and the appeal.',
    defaultOrder: 'The citation is a final order.',
    appealRights: 'You may appeal to the Vellmora court within 30 days.',
  },
  overridePolicy: { policy: 'fixed' },
}

export const XX_CITATION_OPTIONS_ON: LocalOptionValues = {
  'xx.code_board': true,
  'xx.code_board_zoning': true,
}

const base = XX_WITH_CODE_BOARD.manifest

export const XX_CITATION: StatePack = xxPackWith({
  manifest: {
    boardTypes: base.boardTypes,
    rules: [...base.rules, ...XX_CITATION_CLOCKS, XX_CITATION_RULE],
    lifecycles: [...withCaseReopen(base.lifecycles ?? []), ...XX_CITATION_LIFECYCLES],
    linkKinds: [...(base.linkKinds ?? []), ...XX_CITATION_LINK_KINDS],
    localOptions: {
      ...base.localOptions,
      options: [...base.localOptions.options, ...XX_CITATION_OPTIONS],
    },
  },
})
