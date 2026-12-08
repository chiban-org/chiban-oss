import {
  NH_APPEAL_OF,
  NH_BOARD_APPEAL_KEY,
  NH_COMPONENT_APPEAL_KEY,
  NH_COMPONENT_REHEARING_KEY,
  NH_COURT_PETITION_KEY,
  NH_REHEARING_KEY,
} from '@packs/nh/lifecycles/appeals'
import {
  NH_BUILDING_NOTICE_APPEAL_KEY,
  NH_BUILDING_ORDER_APPEAL_KEY,
  NH_NOTICE_APPEAL_KEY,
  NH_NOTICE_APPEAL_OF,
  NH_ORDER_APPEAL_KEY,
  NH_ORDER_APPEAL_OF,
} from '@packs/nh/lifecycles/enforcementAppeals'
import { RSA_676_5, RSA_677_2, RSA_677_4, RSA_677_15 } from '@packs/nh/rules/boardUrls'
import type { AppealRoute } from '@/features/packs/schema'

const opens = (lifecycle: string) => ({ lifecycle, linkKind: NH_APPEAL_OF, openWith: 'file' })

const RSA_676_5_I = 'RSA 676:5 I'
const RSA_155A_3D_I = {
  label: 'RSA 155-A:3-d I',
  url: 'https://gc.nh.gov/rsa/html/XII/155-A/155-A-3-d.htm',
}
const ADMIN_WINDOW = 'nh.appeal.admin_to_zba'
const BUILDING_CODE_BOARD = 'Building code board of appeals'

export const NH_BOARD_APPROVALS = [
  'nh.pb_site_plan',
  'nh.pb_subdivision',
  'nh.pb_conditional_use',
  'nh.pb_design_review',
  'nh.zba_variance',
  'nh.zba_special_exception',
  'nh.zba_administrative_appeal',
  'nh.zba_equitable_waiver',
  'nh.zba_rehearing_motion',
]

const orderAppeal = {
  from: { transitions: ['issue_order'] },
  linkKind: NH_ORDER_APPEAL_OF,
  openWith: 'file',
  node: null,
}
const noticeAppeal = {
  from: { transitions: ['send_notice'] },
  linkKind: NH_NOTICE_APPEAL_OF,
  openWith: 'file',
  node: null,
}

export const NH_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'nh.admin_to_zba',
    label: RSA_676_5_I,
    from: { node: 'administrative_decision' },
    ...opens(NH_BOARD_APPEAL_KEY),
    admittedWhileHeld: true,
    node: 'board_appeal',
    windowRuleKey: 'nh.appeal.admin_to_zba',
    citation: { label: RSA_676_5_I, url: RSA_676_5 },
  },
  {
    key: 'nh.issuance_appeal',
    label: RSA_676_5_I,
    from: { transitions: ['issue', 'issue_at_counter'] },
    excludedClassifications: NH_BOARD_APPROVALS,
    ...opens(NH_BOARD_APPEAL_KEY),
    node: null,
    windowRuleKey: ADMIN_WINDOW,
    citation: { label: RSA_676_5_I, url: RSA_676_5 },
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
    key: 'nh.component_rehearing',
    label: 'RSA 677:2',
    from: { node: 'appeals_decision' },
    when: { linkedComponent: true, label: 'a linked zoning component' },
    ...opens(NH_COMPONENT_REHEARING_KEY),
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
  {
    key: 'nh.order_appeal',
    label: RSA_676_5_I,
    ...orderAppeal,
    parentLifecycles: ['nh.zoning_order'],
    lifecycle: NH_ORDER_APPEAL_KEY,
    windowRuleKey: ADMIN_WINDOW,
    citation: { label: RSA_676_5_I, url: RSA_676_5 },
  },
  {
    key: 'nh.building_order_appeal',
    label: BUILDING_CODE_BOARD,
    body: BUILDING_CODE_BOARD,
    ...orderAppeal,
    parentLifecycles: ['nh.building_order'],
    lifecycle: NH_BUILDING_ORDER_APPEAL_KEY,
    windowRuleKey: null,
    citation: RSA_155A_3D_I,
  },
  {
    key: 'nh.notice_appeal',
    label: RSA_676_5_I,
    ...noticeAppeal,
    lifecycle: NH_NOTICE_APPEAL_KEY,
    windowRuleKey: ADMIN_WINDOW,
    citation: { label: RSA_676_5_I, url: RSA_676_5 },
  },
  {
    key: 'nh.building_notice_appeal',
    label: BUILDING_CODE_BOARD,
    body: BUILDING_CODE_BOARD,
    ...noticeAppeal,
    findingKinds: ['building_code'],
    lifecycle: NH_BUILDING_NOTICE_APPEAL_KEY,
    windowRuleKey: null,
    citation: RSA_155A_3D_I,
  },
]
