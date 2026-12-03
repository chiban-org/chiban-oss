import type { AppealRoute } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const KRS_100_347 = krs(KY_STATUTE_IDS.krs100347)

export const KY_APPEAL_ROUTES: AppealRoute[] = [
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
