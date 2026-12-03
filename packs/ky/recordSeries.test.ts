import { describe, expect, it } from 'vitest'
import type { Retention } from '@/features/packs/schema'
import { KY_PACK } from './index'
import { KY_PACK_MANIFEST } from './manifest'
import { KY_RECORD_SERIES, KY_RECORD_SERIES_DEFAULTS } from './recordSeries'

function seriesOf(key: string) {
  const found = KY_RECORD_SERIES.find((s) => s.key === key)
  if (found === undefined) throw new Error(`no series ${key}`)
  return found
}

const RETENTION: ReadonlyArray<readonly [string, Retention]> = [
  ['ky.rs.open_records', { kind: 'event', events: ['request_completed'], plusYears: 1 }],
  ['ky.rs.open_records_register', { kind: 'duration', years: 5 }],
  ['ky.rs.complaints', { kind: 'duration', years: 2 }],
  ['ky.rs.violation_files', { kind: 'event', events: ['case_closed'], plusYears: 0 }],
  ['ky.rs.building_permits', { kind: 'duration', years: 5 }],
  [
    'ky.rs.residential_building',
    { kind: 'event', events: ['occupancy_certificate_issued'], plusYears: 1 },
  ],
  [
    'ky.rs.commercial_building',
    { kind: 'event', events: ['occupancy_certificate_issued'], plusYears: 2 },
  ],
  [
    'ky.rs.building_never_issued',
    {
      kind: 'event',
      events: ['application_withdrawn', 'application_denied', 'permit_expired'],
      plusYears: 1,
    },
  ],
  [
    'ky.rs.certificates_of_occupancy',
    { kind: 'event', events: ['building_removed'], plusYears: 0 },
  ],
  ['ky.rs.inspection_reports', { kind: 'duration', years: 3 }],
  ['ky.rs.variances_conditional_uses', { kind: 'permanent' }],
  ['ky.rs.plats', { kind: 'permanent' }],
  ['ky.rs.site_plans', { kind: 'permanent' }],
  ['ky.rs.minutes', { kind: 'permanent' }],
]

describe('Kentucky record series', () => {
  it('cites a KDLA series on every record series', () => {
    for (const series of KY_RECORD_SERIES) {
      expect(series.citation.label).toMatch(/, L\d{4}$/)
      expect(
        series.citation.label.startsWith(
          'KDLA Local Government General Records Retention Schedule, ',
        ),
      ).toBe(true)
      expect(new URL(series.citation.url).host).toBe('kdla.ky.gov')
    }
  })

  it.each(RETENTION)('keeps %s for the schedule retention', (key, retention) => {
    expect(seriesOf(key).retention).toEqual(retention)
  })

  it('declares exactly the scheduled series', () => {
    expect(KY_RECORD_SERIES.map((s) => s.key).sort()).toEqual(RETENTION.map(([k]) => k).sort())
  })

  it('sends withdrawn and denied building plans to the never-issued series', () => {
    for (const key of ['ky.rs.residential_building', 'ky.rs.commercial_building'])
      expect(seriesOf(key).outcomes).toEqual({
        withdrawn: 'ky.rs.building_never_issued',
        denied: 'ky.rs.building_never_issued',
      })
  })

  it('says the schedule allows destruction after 180 days on never-issued plans', () => {
    expect(seriesOf('ky.rs.building_never_issued').label).toContain('180 days')
  })

  it('says the board minutes are the permanent record of a variance or conditional use', () => {
    expect(seriesOf('ky.rs.variances_conditional_uses').label).toBe(
      "The board's minutes are the permanent record (L4938); duplicates may be destroyed when no longer needed (L4985). Chiban keeps the file until the town disposes of it.",
    )
  })

  it('fills every record series role', () => {
    const roles = KY_PACK_MANIFEST.roles.recordSeries
    expect(roles.rtkCorrespondence).toBe('ky.rs.open_records')
    expect(roles.complaintLog).toBe('ky.rs.complaints')
    expect(roles.codeEnforcementFiles).toBe('ky.rs.violation_files')
    expect(roles.publicParcelFiles).toEqual([
      'ky.rs.building_permits',
      'ky.rs.residential_building',
      'ky.rs.commercial_building',
      'ky.rs.certificates_of_occupancy',
    ])
  })

  it('defaults board and commission files to the permanent series', () => {
    expect(KY_RECORD_SERIES_DEFAULTS.byClassification).toMatchObject({
      'ky.map_amendment': 'ky.rs.site_plans',
      'ky.boa_variance': 'ky.rs.variances_conditional_uses',
      'ky.boa_conditional_use': 'ky.rs.variances_conditional_uses',
      'ky.boa_admin_appeal': 'ky.rs.variances_conditional_uses',
      'ky.plat_preliminary': 'ky.rs.plats',
      'ky.plat_final': 'ky.rs.plats',
    })
    const keys = new Set(KY_RECORD_SERIES.map((s) => s.key))
    for (const key of Object.values(KY_RECORD_SERIES_DEFAULTS.byClassification))
      expect(keys.has(key)).toBe(true)
  })

  it('gives every starter classification a record series', () => {
    for (const classification of KY_PACK.manifest.classifications) {
      if (classification.key === 'ky.enforcement_zoning') continue
      expect(
        KY_RECORD_SERIES_DEFAULTS.byClassification[classification.key],
        classification.key,
      ).toBeDefined()
    }
    expect(KY_RECORD_SERIES_DEFAULTS.byClassification['ky.electrical']).toBe(
      'ky.rs.building_permits',
    )
  })
})
