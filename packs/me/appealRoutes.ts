import { ME_URLS } from '@packs/me/rules/urls'
import type { AppealRoute } from '@/features/packs/schema'

const SECTION_2691 = (paragraph: string) => ({
  label: `30-A MRSA §2691(3)${paragraph}`,
  url: ME_URLS.title30Asec2691,
})
const SECTION_4353_1 = { label: '30-A MRSA §4353(1)', url: ME_URLS.title30Asec4353 }
const OTHER_DECISIONS = { label: '30-A MRSA §4482-A, §4482-B', url: ME_URLS.title30Asec4482A }
const SIGNIFICANT = { label: '30-A MRSA §4482(3)', url: ME_URLS.title30Asec4482 }
const PLANNING_FINAL = 'the planning board gave the last municipal approval'

export const ME_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'me.admin_to_boa',
    label: SECTION_4353_1.label,
    from: { node: 'administrative_decision' },
    node: 'board_appeal',
    windowRuleKey: 'me.appeal.admin_to_boa',
    citation: SECTION_4353_1,
  },
  {
    key: 'me.boa_decision',
    label: SECTION_4353_1.label,
    from: { node: 'board_appeal' },
    node: 'appeals_decision',
    windowRuleKey: null,
    citation: SECTION_4353_1,
  },
  {
    key: 'me.boa_court',
    label: SECTION_2691('(G), (H)').label,
    from: { node: 'appeals_decision' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.boa_court',
    citation: SECTION_2691('(G), (H)'),
  },
  {
    key: 'me.boa_court_after_planning_board',
    label: '30-A MRSA §2691(3); §4482-A(1)',
    from: { node: 'appeals_decision' },
    when: { outcome: 'granted', finalReviewBoard: 'planning_board', label: PLANNING_FINAL },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.boa_court_after_planning_board',
    citation: { label: '30-A MRSA §2691(3); §4482-A(1)', url: ME_URLS.title30Asec4482A },
  },
  {
    key: 'me.boa_reconsideration',
    label: SECTION_2691('(F)').label,
    from: { node: 'appeals_decision' },
    node: 'rehearing_motion',
    windowRuleKey: 'me.appeal.boa_reconsideration',
    citation: SECTION_2691('(F)'),
  },
  {
    key: 'me.reconsideration_vote',
    label: SECTION_2691('(F)').label,
    from: { node: 'rehearing_motion' },
    node: 'rehearing_outcome',
    windowRuleKey: null,
    citation: SECTION_2691('(F)'),
  },
  {
    key: 'me.boa_court_after_reconsideration',
    label: SECTION_2691('(F), (H)').label,
    from: { node: 'rehearing_outcome' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.boa_court_after_reconsideration',
    citation: SECTION_2691('(F), (H)'),
  },
  {
    key: 'me.boa_court_after_refusal',
    label: SECTION_2691('(G), (H)').label,
    from: { node: 'rehearing_outcome' },
    when: { outcome: 'denied', label: 'reconsideration refused' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.boa_court',
    citation: SECTION_2691('(G), (H)'),
  },
  {
    key: 'me.boa_court_after_refusal_planning_board',
    label: '30-A MRSA §2691(3); §4482-A(1)',
    from: { node: 'rehearing_outcome' },
    when: {
      outcome: 'denied',
      originalOutcome: 'granted',
      finalReviewBoard: 'planning_board',
      label:
        'reconsideration of an approval refused, the planning board gave the last municipal approval',
    },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.boa_court_after_planning_board',
    citation: { label: '30-A MRSA §2691(3); §4482-A(1)', url: ME_URLS.title30Asec4482A },
  },
  {
    key: 'me.board_court_denial',
    label: OTHER_DECISIONS.label,
    from: { node: 'planning_decision' },
    when: { outcome: 'denied', label: 'denied' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.board_court_denial',
    citation: OTHER_DECISIONS,
  },
  {
    key: 'me.board_court_final',
    label: OTHER_DECISIONS.label,
    from: { node: 'planning_decision' },
    when: { outcome: 'granted', label: 'approved' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.board_court_final',
    citation: OTHER_DECISIONS,
  },
  {
    key: 'me.significant_denial',
    label: SIGNIFICANT.label,
    from: { node: 'planning_decision' },
    when: { outcome: 'denied', significant: true, label: 'a significant decision, denied' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.significant_denial',
    citation: SIGNIFICANT,
  },
  {
    key: 'me.significant_final',
    label: SIGNIFICANT.label,
    from: { node: 'planning_decision' },
    when: { outcome: 'granted', significant: true, label: 'a significant decision, approved' },
    node: 'court_petition',
    windowRuleKey: 'me.appeal.significant_final',
    citation: SIGNIFICANT,
  },
]
