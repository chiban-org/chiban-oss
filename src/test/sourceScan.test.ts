import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import { filesMatching, statusAccess } from './sourceScan'

it('finds a planted string and skips a test file', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'scan-'))
  await mkdir(path.join(root, 'inner'))
  await writeFile(path.join(root, 'inner', 'a.ts'), 'export const x = "needle"\n')
  await writeFile(path.join(root, 'inner', 'a.test.ts'), 'export const y = "needle"\n')
  await writeFile(path.join(root, 'b.ts'), 'export const z = 1\n')
  expect(await filesMatching([root], /needle/)).toEqual([path.join(root, 'inner', 'a.ts')])
})

it('flags a status literal only beside a status or state identifier', () => {
  const scan = statusAccess(['awaiting_decision', 'closed'])
  expect(scan.test("if (row.status === 'awaiting_decision') return")).toBe(true)
  expect(scan.test("eq(rtkRequests.status, 'closed')")).toBe(true)
  expect(scan.test("label: 'closed'")).toBe(false)
  expect(scan.test("const word = 'closed'")).toBe(false)
})
