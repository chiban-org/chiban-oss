import type { AppealRoute } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const KRS_100_347 = krs(KY_STATUTE_IDS.krs100347)

export const KY_APPEAL_ROUTES: AppealRoute[] = [
  {
    from: 'administrative_decision',
    excludedClassifications: ['ky.bp_commercial', 'ky.bp_single_family', 'ky.electrical'],
    to: 'board_appeal',
    windowRuleKey: 'ky.appeal.admin_to_boa',
    windowStartsFrom: 'appellant_notice_receipt',
    citation: { label: 'KRS 100.261', url: krs(KY_STATUTE_IDS.krs100261) },
  },
  {
    from: 'board_appeal',
    to: 'appeals_decision',
    windowRuleKey: null,
    citation: { label: 'KRS 100.263', url: krs(KY_STATUTE_IDS.krs100263) },
  },
  {
    from: 'appeals_decision',
    to: 'court_petition',
    windowRuleKey: 'ky.appeal.boa_court',
    citation: { label: 'KRS 100.347(1)', url: KRS_100_347 },
  },
  {
    from: 'legislative_decision',
    to: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(3)', url: KRS_100_347 },
  },
  {
    from: 'planning_decision',
    to: 'court_petition',
    windowRuleKey: 'ky.appeal.court',
    citation: { label: 'KRS 100.347(2)', url: KRS_100_347 },
  },
]
