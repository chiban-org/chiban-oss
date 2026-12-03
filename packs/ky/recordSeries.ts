import type { RecordSeries } from '@/features/packs/schema'
import { KY_URLS } from './urls'

const SCHEDULE = 'KDLA Local Government General Records Retention Schedule'
const NEVER_ISSUED = 'ky.rs.building_never_issued'

function series(ids: string): RecordSeries['citation'] {
  return { label: `${SCHEDULE}, ${ids}`, url: KY_URLS.retentionSchedule }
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
    key: 'ky.rs.residential_building',
    version: 1,
    label: 'Residential building plans and file',
    citation: series('L5083'),
    retention: { kind: 'event', events: ['occupancy_certificate_issued'], plusYears: 1 },
    preservation: 'pdfa',
    outcomes: { withdrawn: NEVER_ISSUED, denied: NEVER_ISSUED },
  },
  {
    key: 'ky.rs.commercial_building',
    version: 1,
    label: 'Commercial building plans and file',
    citation: series('L5084'),
    retention: { kind: 'event', events: ['occupancy_certificate_issued'], plusYears: 2 },
    preservation: 'pdfa',
    outcomes: { withdrawn: NEVER_ISSUED, denied: NEVER_ISSUED },
  },
  {
    key: NEVER_ISSUED,
    version: 1,
    label:
      'Building plans with no permit issued. The schedule allows destruction after 180 days; Chiban counts whole years, so it keeps them 1 year.',
    citation: series('L5083, L5084'),
    retention: {
      kind: 'event',
      events: ['application_withdrawn', 'application_denied', 'permit_expired'],
      plusYears: 1,
    },
    preservation: 'original',
  },
  {
    key: 'ky.rs.certificates_of_occupancy',
    version: 1,
    label: 'Certificates of occupancy',
    citation: series('L5360'),
    retention: { kind: 'event', events: ['building_removed'], plusYears: 0 },
    preservation: 'pdfa',
  },
  {
    key: 'ky.rs.inspection_reports',
    version: 1,
    label: 'Inspection reports',
    citation: series('L5361'),
    retention: { kind: 'duration', years: 3 },
    preservation: 'original',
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
    retention: { kind: 'event', events: ['request_completed'], plusYears: 1 },
    preservation: 'original',
  },
  {
    key: 'ky.rs.open_records_register',
    version: 1,
    label: 'Open records register',
    citation: series('L4962'),
    retention: { kind: 'duration', years: 5 },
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
  {
    key: 'ky.rs.variances_conditional_uses',
    version: 1,
    label:
      "The board's minutes are the permanent record (L4938); duplicates may be destroyed when no longer needed (L4985). Chiban keeps the file until the town disposes of it.",
    citation: series('L4985, L4938'),
    retention: { kind: 'permanent' },
    preservation: 'pdfa',
  },
  {
    key: 'ky.rs.plats',
    version: 1,
    label: 'Maps and plats',
    citation: series('L4970'),
    retention: { kind: 'permanent' },
    preservation: 'pdfa',
  },
  {
    key: 'ky.rs.site_plans',
    version: 1,
    label: 'Site development plans',
    citation: series('L4976'),
    retention: { kind: 'permanent' },
    preservation: 'pdfa',
  },
  {
    key: 'ky.rs.minutes',
    version: 1,
    label: 'Official minutes',
    citation: series('L4938'),
    retention: { kind: 'permanent' },
    preservation: 'pdfa',
  },
]

export const KY_RECORD_SERIES_DEFAULTS = {
  byClassification: {
    'ky.bp_commercial': 'ky.rs.building_permits',
    'ky.bp_single_family': 'ky.rs.building_permits',
    'ky.electrical': 'ky.rs.building_permits',
    'ky.map_amendment': 'ky.rs.site_plans',
    'ky.boa_variance': 'ky.rs.variances_conditional_uses',
    'ky.boa_conditional_use': 'ky.rs.variances_conditional_uses',
    'ky.boa_admin_appeal': 'ky.rs.variances_conditional_uses',
    'ky.plat_preliminary': 'ky.rs.plats',
    'ky.plat_final': 'ky.rs.plats',
  } as Record<string, string>,
  byApplicationType: {} as Record<string, string>,
}
