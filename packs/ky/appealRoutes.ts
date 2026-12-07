import type { AppealRoute } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const KRS_100_347 = krs(KY_STATUTE_IDS.krs100347)

export const KY_APPEAL_ROUTES: AppealRoute[] = [
  {
    key: 'ky.admin_to_boa',
    label: 'KRS 100.261',
    from: { node: 'administrative_decision' },
    excludedClassifications: ['ky.bp_commercial', 'ky.bp_single_family', 'ky.electrical'],
    node: 'board_appeal',
    windowRuleKey: 'ky.appeal.admin_to_boa',
    windowStartsFrom: 'appellant_notice_receipt',
    citation: { label: 'KRS 100.261', url: krs(KY_STATUTE_IDS.krs100261) },
  },
  {
    key: 'ky.boa_decision',
    label: 'KRS 100.263',
    from: { node: 'board_appeal' },
    node: 'appeals_decision',
    windowRuleKey: null,
    citation: { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) },
  },
  {
    key: 'ky.boa_court',
    label: 'KRS 100.347(1)',
    from: { node: 'appeals_decision' },
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.boa_court',
    citation: { label: 'KRS 100.347(1)', url: KRS_100_347 },
  },
  {
    key: 'ky.legislative_court',
    label: 'KRS 100.347(3)',
    from: { node: 'legislative_decision' },
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(3)', url: KRS_100_347 },
  },
  {
    key: 'ky.planning_court',
    label: 'KRS 100.347(2)',
    from: { node: 'planning_decision' },
    node: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(2)', url: KRS_100_347 },
  },
]
