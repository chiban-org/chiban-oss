import type { ClockRule, OnlyWhen } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_CERTIFICATE_KEY = 'ky.lurc.certificate'
export const KY_MAP_UPDATE_KEY = 'ky.lurc.map_update'

const CITATION = { label: 'KRS 100.3681(1)', url: krs(KY_STATUTE_IDS.krs1003681) }

function followUp(key: string, label: string, onlyWhen: OnlyWhen, consequence: string): ClockRule {
  return {
    kind: 'clock',
    key,
    version: 1,
    label,
    citation: CITATION,
    clockType: 'action_due',
    whose: 'board',
    startEvent: 'final_action_taken',
    length: { unit: 'days', value: 30 },
    direction: 'after',
    consequence: { kind: 'none_stated', text: consequence },
    extension: { allowed: false, note: 'KRS 100.3681 provides no extension.' },
    waivable: false,
    allowedAdjustments: [],
    cancelledBy: 'final_action_taken',
    onlyWhen,
    overridePolicy: { policy: 'fixed' },
  }
}

export const KY_FOLLOW_UP_RULES: ClockRule[] = [
  followUp(
    KY_CERTIFICATE_KEY,
    'File the land use restriction certificate with the county clerk',
    { fact: 'restrictionImposed', is: true },
    'A late or missing certificate does not affect the restriction or the running of any appeal period (KRS 100.3681(4)).',
  ),
  followUp(
    KY_MAP_UPDATE_KEY,
    'Show the map amendment on the official zoning map',
    { fact: 'outcome', in: ['approved', 'approved_with_conditions'] },
    'A late map update does not affect the amendment or the running of any appeal period (KRS 100.3681(4)).',
  ),
]
