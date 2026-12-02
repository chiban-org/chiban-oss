import type { RecordSeries } from '@/features/packs/schema'
import { KY_URLS } from './urls'

const SCHEDULE = 'Local Government General Records Retention Schedule'

function series(id: string): RecordSeries['citation'] {
  return { label: `${SCHEDULE}, ${id}`, url: KY_URLS.retentionSchedule }
}

export const KY_RECORD_SERIES: RecordSeries[] = [
  {
    key: 'ky.rs.building_permits',
    version: 1,
    label: 'Building permits',
    citation: series('L4982'),
    retention: { kind: 'duration', years: 5 },
    preservation: 'pdfa',
  },
  {
    key: 'ky.rs.violation_files',
    version: 1,
    label: 'Violation file: zoning, building and housing',
    citation: series('L5362'),
    retention: { kind: 'event', events: ['case_closed'], plusYears: 0 },
    preservation: 'original',
  },
  {
    key: 'ky.rs.open_records',
    version: 1,
    label: 'Open records request for inspection and disposition record',
    citation: series('L4963'),
    retention: { kind: 'duration', years: 1 },
    preservation: 'original',
  },
  {
    key: 'ky.rs.complaints',
    version: 1,
    label: 'Citizen complaints and petitions',
    citation: series('L4965'),
    retention: { kind: 'duration', years: 2 },
    preservation: 'original',
  },
]

export const KY_RECORD_SERIES_DEFAULTS = {
  byClassification: {
    'ky.bp_commercial': 'ky.rs.building_permits',
    'ky.bp_single_family': 'ky.rs.building_permits',
  } as Record<string, string>,
  byApplicationType: {} as Record<string, string>,
}
