import type { StatePack } from '@/features/packs/schema'

export const KY_PARCEL_ID_FORMATS: StatePack['parcelIdFormats'] = [
  {
    key: 'pva_map',
    label: 'PVA parcel number',
    kind: 'free_text',
    width: null,
    isDisplay: true,
    example: '012-00-00-034.00',
  },
]
