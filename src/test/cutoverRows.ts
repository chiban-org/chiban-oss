const encoder = new TextEncoder()

export const CUTOVER_TEST_COLUMNS = [
  'legacy_number',
  'application_type_key',
  'parcel_id_format',
  'parcel_id',
  'project_title',
  'applicant_name',
  'applicant_email',
  'owner_name',
  'contractor_name',
  'contractor_email',
  'contractor_license_number',
  'state',
  'received_date',
  'completed_date',
  'decided_on',
  'issued_on',
  'fees_paid_in_prior_system',
  'prior_receipt_ref',
  'field.description',
  'field.contractor_license_number',
  'field.work_type',
  'field.classification',
  'field.dwelling_units',
] as const

export type CutoverTestRow = Partial<Record<(typeof CUTOVER_TEST_COLUMNS)[number], string>>

export function cutoverCsv(rows: readonly CutoverTestRow[]): Uint8Array {
  const lines = rows.map((r) =>
    CUTOVER_TEST_COLUMNS.map((c) => `"${new Map(Object.entries(r)).get(c) ?? ''}"`).join(','),
  )
  return encoder.encode([CUTOVER_TEST_COLUMNS.join(','), ...lines].join('\n'))
}

export function electricalRow(legacyNumber: string, extra: CutoverTestRow = {}): CutoverTestRow {
  return {
    legacy_number: legacyNumber,
    application_type_key: 'EL',
    parcel_id_format: 'gis12',
    parcel_id: '007001000000',
    project_title: 'Panel upgrade',
    applicant_name: 'Pat Applicant',
    applicant_email: 'pat@applicant.example',
    state: 'issued',
    received_date: '2027-02-01',
    issued_on: '2027-02-10',
    'field.description': 'Panel upgrade',
    'field.contractor_license_number': 'EL-1',
    ...extra,
  }
}

export function buildingRow(legacyNumber: string, extra: CutoverTestRow = {}): CutoverTestRow {
  return {
    legacy_number: legacyNumber,
    application_type_key: 'BP',
    parcel_id: '007001000000',
    project_title: 'Garage',
    applicant_name: 'Pat Applicant',
    state: 'under_review',
    received_date: '2027-03-01',
    completed_date: '2027-03-05',
    'field.work_type': 'building',
    'field.description': 'Two car garage',
    'field.classification': 'residential',
    'field.dwelling_units': '1',
    ...extra,
  }
}
