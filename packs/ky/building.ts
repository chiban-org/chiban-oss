import { KY_STATUTE_IDS, krs } from './urls'

export const KY_WORKERS_COMP_AFFIDAVIT = {
  key: 'workers_comp_affidavit',
  label: "Workers' compensation and unemployment insurance affidavit",
  citation: { label: 'KRS 198B.060(10)', url: krs(KY_STATUTE_IDS.krs198B060) },
} as const
