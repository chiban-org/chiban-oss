export const KY_STATUTE_IDS = {
  krs446030: 19391,
  krs424130: 48657,
  krs100211: 42977,
  krs1002111: 26727,
  krs100212: 26728,
  krs100213: 26729,
  krs100261: 26751,
  krs100263: 26752,
  krs100241: 26743,
  krs100281: 26759,
  krs100347: 56263,
  krs100991: 26891,
  krs61870: 54794,
  krs61872: 51391,
  krs61878: 56330,
  krs61880: 51394,
  krs198B060: 52659,
  krs198B070: 46902,
  krs227480: 50963,
  krs227A010: 46980,
  krs1003681: 26808,
  krs100237: 43780,
  krs658808: 51308,
  krs658825: 46455,
  krs658828: 45193,
  krs658831: 45194,
} as const

export function krs(id: number): string {
  return `https://apps.legislature.ky.gov/law/statutes/statute.aspx?id=${id}`
}

export const KY_URLS = {
  retentionSchedule:
    'https://kdla.ky.gov/records/RetentionSchedules/Documents/Local%20Records%20Schedules/LocalGovernmentGeneralRecordsRetentionSchedule.pdf',
  kar815007120: 'https://apps.legislature.ky.gov/law/KAR/815/007/120reg.pdf',
  kar815007125: 'https://apps.legislature.ky.gov/law/KAR/815/007/125reg.pdf',
} as const
