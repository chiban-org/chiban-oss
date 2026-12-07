import type { AppealRoute } from '@/features/packs/schema'
import { KY_APPEAL_OF } from './lifecycleRoles'
import { KY_APPEAL_OPENING, KY_BOARD_APPEAL_KEY, KY_COURT_PETITION_KEY } from './lifecycles/appeals'
import { KY_STATUTE_IDS, krs } from './urls'

const KRS_100_347 = krs(KY_STATUTE_IDS.krs100347)
const KRS_100_261 = { label: 'KRS 100.261', url: krs(KY_STATUTE_IDS.krs100261) }

const toBoard = {
  lifecycle: KY_BOARD_APPEAL_KEY,
  linkKind: KY_APPEAL_OF,
  openWith: KY_APPEAL_OPENING,
}
const toCourt = {
  lifecycle: KY_COURT_PETITION_KEY,
  linkKind: KY_APPEAL_OF,
  openWith: KY_APPEAL_OPENING,
}

export const KY_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'ky.admin_to_boa',
    label: 'KRS 100.261',
    from: { node: 'administrative_decision' },
    excludedClassifications: ['ky.bp_commercial', 'ky.bp_single_family', 'ky.electrical'],
    ...toBoard,
    node: 'board_appeal',
    windowRuleKey: 'ky.appeal.admin_to_boa',
    windowStartsFrom: 'appellant_notice_receipt',
    citation: KRS_100_261,
  },
  {
    key: 'ky.issuance_appeal',
    label: 'Appeal of an issued permit',
    from: { transitions: ['issue', 'issue_at_counter'] },
    ...toBoard,
    node: null,
    windowRuleKey: null,
    citation: KRS_100_261,
  },
  {
    key: 'ky.boa_court',
    label: 'KRS 100.347(1)',
    from: { node: 'appeals_decision' },
    ...toCourt,
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.boa_court',
    citation: { label: 'KRS 100.347(1)', url: KRS_100_347 },
  },
  {
    key: 'ky.legislative_court',
    label: 'KRS 100.347(3)',
    from: { node: 'legislative_decision' },
    ...toCourt,
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(3)', url: KRS_100_347 },
  },
  {
    key: 'ky.planning_court',
    label: 'KRS 100.347(2)',
    from: { node: 'planning_decision' },
    ...toCourt,
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(2)', url: KRS_100_347 },
  },
]
