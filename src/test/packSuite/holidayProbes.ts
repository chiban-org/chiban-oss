import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'

export interface HolidayProbe {
  readonly year: number
  readonly holiday: string
}

export const HOLIDAY_PROBES = perPack<readonly HolidayProbe[]>('HOLIDAY_PROBES', [
  ['me', [{ year: 2028, holiday: 'Juneteenth' }]],
  ['nh', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
  [
    'ky',
    [
      { year: 2027, holiday: "Lincoln's Birthday" },
      { year: 2027, holiday: 'Robert E. Lee Day' },
    ],
  ],
])
