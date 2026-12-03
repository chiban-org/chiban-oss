import type { OnOffOption } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const KRS_65_8808 = krs(KY_STATUTE_IDS.krs658808)
const KRS_65_8825 = krs(KY_STATUTE_IDS.krs658825)
const NO_GATES = { classifications: [], provisionKinds: [] }

export const KY_CITATION_OPTIONS: OnOffOption[] = [
  {
    kind: 'on_off',
    key: 'code_enforcement_board',
    label: 'The town has a code enforcement board',
    historyLabel: 'Code enforcement board',
    citation: { label: 'KRS 65.8808', url: KRS_65_8808 },
    help: "Turn this on when the town's ordinance routes enforcement to a code enforcement board under KRS 65.8801 to 65.8839. A citation can only name a fine schedule entry whose ordinance section the town has confirmed makes each violation a civil offense, as KRS 65.8808(2) requires. An ordinance may not make a violation a civil offense when the same conduct is also a criminal offense or a moving motor vehicle offense under the Kentucky Revised Statutes, except criminal littering under KRS 433.753 and littering of public waters under KRS 433.757 (KRS 65.8808(3)).",
    default: false,
    gates: NO_GATES,
  },
  {
    kind: 'on_off',
    key: 'ceb_hears_zoning',
    label: 'The code enforcement board hears zoning citations',
    historyLabel: 'Board hears zoning',
    citation: { label: 'KRS 65.8808(2), (3); KRS 100.991', url: KRS_65_8808 },
    help: 'KRS 65.8808(2) lets a code enforcement board enforce any zoning ordinance whose terms make each violation a civil offense. KRS 65.8808(3) bars that classification where the same conduct is a criminal offense, and KRS 100.991(1) makes a zoning violation finable upon conviction. No court has decided whether that bar reaches zoning. Legislative staff read it that way in 2010 and two bills to change it failed. Some Kentucky cities route zoning citations to their boards, and Hengehold v. City of Florence (Ky. App. 2020) reviewed such an order on the merits without raising the bar. Citations to District Court under KRS 100.991 and KRS 431.015 stay available either way.',
    requires: { option: 'code_enforcement_board', is: true },
    default: false,
    gates: NO_GATES,
  },
  {
    kind: 'on_off',
    key: 'citation_response_business_days',
    label: 'Count the citation response period in business days',
    historyLabel: 'Citation response in business days',
    citation: { label: 'KRS 65.8825(6); KRS 446.030', url: KRS_65_8825 },
    help: "KRS 65.8825(6) gives seven days from the date a citation is issued, and KRS 446.030 counts that in calendar days. Turn this on only if the town's ordinance gives seven business days. It can only lengthen the period.",
    default: false,
    gates: NO_GATES,
  },
]
