import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { RTK_STATUSES } from '@/db/schema'
import { filesMatching, statusAccess } from '@/test/sourceScan'

const E5_ROOTS = ['src/features/rtk', 'src/app/(staff)/staff/records/requests']
const E5_SINGLE_FILES = [
  'src/db/schema/rightToKnow.ts',
  'src/features/portal/recordsRequests.ts',
  'src/features/search/recordMatchesRecords.ts',
  'src/features/export/m10Specs.ts',
  'src/features/demo/seedRtk.ts',
  'src/test/packSuite/records.ts',
  'src/test/packSuite/renderCases.ts',
]
const DUE_COLUMNS =
  /rtkRequests\.(?:responseDue|statedDue|openDueOn)\b|\b(?:response_due|open_due_on|openDueOn)\b|['"]stated_due['"]|\.(?:set|values)\(\{[^}]*\b(?:responseDue|statedDue)\b/
const INTAKE_RESPONSE_DUE = 'responseDue: intakeDue,'

async function e5Files(pattern: RegExp): Promise<string[]> {
  const singles: string[] = []
  for (const file of E5_SINGLE_FILES) {
    if (pattern.test(await readFile(file, 'utf8'))) singles.push(file)
  }
  return [...(await filesMatching(E5_ROOTS, pattern)), ...singles].sort()
}

async function matchingLines(file: string, pattern: RegExp): Promise<string[]> {
  return (await readFile(file, 'utf8'))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => pattern.test(line))
}

describe('records request readers name no status and read no due column', () => {
  it('names no request status', async () =>
    expect(await e5Files(statusAccess(RTK_STATUSES))).toEqual([]))

  it('reads and writes the due columns nowhere but the schema and the intake copy', async () => {
    expect(await e5Files(DUE_COLUMNS)).toEqual([
      'src/db/schema/rightToKnow.ts',
      'src/features/rtk/requests.ts',
    ])
    expect(await matchingLines('src/features/rtk/requests.ts', /\bresponseDue:/)).toEqual([
      INTAKE_RESPONSE_DUE,
    ])
  })
})
