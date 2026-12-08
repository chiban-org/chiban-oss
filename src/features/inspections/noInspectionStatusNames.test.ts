import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { INSPECTION_STATUSES } from '@/db/schema'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const E4_FOLDERS = [
  'src/features/inspections',
  'src/app/(staff)/staff/inspections',
  'src/app/(public)/portal/applications/[applicationId]/inspections',
]

const E4_FILES = [
  'src/features/calendar/deliverPush.ts',
  'src/features/parcels/lotInspection.ts',
  'src/features/parcels/openGroupsInspections.ts',
  'src/features/contractors/dashboardInspections.ts',
  'src/features/gates/coreGates.ts',
  'src/features/certificates/issueCertificate.ts',
  'src/features/portal/inspectionLabel.ts',
  'src/features/records/ancestry.ts',
  'src/features/records/assignments.ts',
  'src/features/records/worklistSql.ts',
  'src/features/demo/seedInspections.ts',
  'src/features/demo/seedAppealedInspection.ts',
  'src/app/(staff)/staff/applications/[applicationId]/inspectionsPanel.tsx',
  'src/app/(staff)/staff/applications/[applicationId]/inspectorSections.tsx',
]

const STATUS_COLUMN = /inspections\.status\b|InspectionStatus\b|INSPECTION_STATUSES\b/

async function filesWith(pattern: RegExp): Promise<string[]> {
  const hits = await filesMatching(E4_FOLDERS, pattern)
  for (const file of E4_FILES) {
    if (pattern.test(await readFile(file, 'utf8'))) hits.push(file)
  }
  return hits.sort()
}

describe('inspection readers', () => {
  it('name no inspection status next to a status or state', async () => {
    expect(await filesWith(statusAccess(INSPECTION_STATUSES))).toEqual([])
  })

  it('read no inspection status column', async () => {
    expect(await filesWith(STATUS_COLUMN)).toEqual([])
  })
})
