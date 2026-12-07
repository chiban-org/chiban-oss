import {
  NH_APPEAL_OF,
  NH_BOARD_APPEAL_KEY,
  NH_COMPONENT_APPEAL_KEY,
  NH_COURT_PETITION_KEY,
  NH_REHEARING_KEY,
} from '@packs/nh/lifecycles/appeals'
import { RSA_676_5, RSA_677_2, RSA_677_4, RSA_677_15 } from '@packs/nh/rules/boardUrls'
import type { AppealRoute } from '@/features/packs/schema'

const opens = (lifecycle: string) => ({ lifecycle, linkKind: NH_APPEAL_OF, openWith: 'file' })

export const NH_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'nh.admin_to_zba',
    label: 'RSA 676:5 I',
    from: { node: 'administrative_decision' },
    ...opens(NH_BOARD_APPEAL_KEY),
    admittedWhileHeld: true,
    node: 'board_appeal',
    windowRuleKey: 'nh.appeal.admin_to_zba',
    citation: { label: 'RSA 676:5 I', url: RSA_676_5 },
  },
  {
    key: 'nh.issuance_appeal',
    label: 'RSA 676:5 I',
    from: { transitions: ['issue', 'issue_at_counter'] },
    ...opens(NH_BOARD_APPEAL_KEY),
    node: null,
    windowRuleKey: null,
    citation: { label: 'RSA 676:5 I', url: RSA_676_5 },
  },
  {
    key: 'nh.zba_rehearing',
    label: 'RSA 677:2',
    from: { node: 'appeals_decision' },
    ...opens(NH_REHEARING_KEY),
    node: 'rehearing_motion',
    windowRuleKey: 'nh.appeal.zba_rehearing',
    citation: { label: 'RSA 677:2', url: RSA_677_2 },
  },
  {
    key: 'nh.zba_court',
    label: 'RSA 677:4',
    from: { node: 'rehearing_outcome' },
    when: { outcome: 'denied', label: 'denied' },
    ...opens(NH_COURT_PETITION_KEY),
    node: 'court_petition',
    windowRuleKey: 'nh.appeal.zba_court',
    citation: { label: 'RSA 677:4', url: RSA_677_4 },
  },
  {
    key: 'nh.pb_court',
    label: 'RSA 677:15 I',
    from: { node: 'planning_decision' },
    ...opens(NH_COURT_PETITION_KEY),
    node: 'court_petition',
    windowRuleKey: 'nh.appeal.pb_court',
    citation: { label: 'RSA 677:15 I', url: RSA_677_15 },
  },
  {
    key: 'nh.pb_to_zba',
    label: 'RSA 677:15 I-a',
    from: { node: 'planning_decision' },
    when: { linkedComponent: true, label: 'zoning matters appealable under RSA 676:5 III' },
    ...opens(NH_COMPONENT_APPEAL_KEY),
    admittedWhileHeld: true,
    node: 'board_appeal',
    windowRuleKey: 'nh.appeal.admin_to_zba',
    citation: { label: 'RSA 677:15 I-a', url: RSA_677_15 },
  },
  {
    key: 'nh.pb_court_after_zba',
    label: 'RSA 677:15 I-a',
    from: { node: 'rehearing_outcome' },
    when: { outcome: 'denied', linkedComponent: true, label: 'denied on a linked component' },
    ...opens(NH_COURT_PETITION_KEY),
    node: 'court_petition',
    windowRuleKey: 'nh.appeal.pb_court_after_zba',
    citation: { label: 'RSA 677:15 I-a', url: RSA_677_15 },
  },
]
