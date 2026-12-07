import { describe, expect, it } from 'vitest'
import type { ApplicationStage } from './applicationStage'
import { type RecordViewInput, recordViewFor } from './recordView'

const stage = (
  category: ApplicationStage['category'],
  entered: ApplicationStage['entered'] = null,
  suspended = false,
) => ({ category, draft: false, entered, suspended }) satisfies ApplicationStage

const inspector: RecordViewInput = {
  recordsInspections: true,
  managesWorkflow: false,
  issuesPermits: false,
  stage: stage('active'),
  inspectionCount: 0,
}

describe('which shape of the record page a viewer gets', () => {
  it('gives the inspection view to someone who records inspections on an issued permit', () => {
    expect(recordViewFor(inspector)).toBe('inspector')
  })

  it('keeps the inspection view once a record has inspections, whatever its state', () => {
    expect(
      recordViewFor({ ...inspector, stage: stage('closed_approved'), inspectionCount: 2 }),
    ).toBe('inspector')
    expect(
      recordViewFor({ ...inspector, stage: stage('active', null, true), inspectionCount: 1 }),
    ).toBe('inspector')
  })

  it('keeps the office page before issuance, where the inspector has other work to do', () => {
    expect(recordViewFor({ ...inspector, stage: stage('open') })).toBe('office')
    expect(recordViewFor({ ...inspector, stage: stage('decided') })).toBe('office')
  })

  it('keeps the office page for anyone who manages the workflow or issues permits', () => {
    expect(recordViewFor({ ...inspector, managesWorkflow: true })).toBe('office')
    expect(recordViewFor({ ...inspector, issuesPermits: true })).toBe('office')
  })

  it('keeps the office page for staff who do not record inspections', () => {
    expect(recordViewFor({ ...inspector, recordsInspections: false, inspectionCount: 3 })).toBe(
      'office',
    )
  })
})
