import { createHash } from 'node:crypto'
import { expect } from 'vitest'
import type { ExportManifest } from '@/features/export/manifest'

export const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export function entityRows(entries: Map<string, Buffer>, manifest: ExportManifest, name: string) {
  const entity = manifest.entities.find((e) => e.name === name)
  const text = entries.get(entity?.path ?? '')?.toString('utf8') ?? ''
  return text
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
}

export function expectSameShape(
  name: string,
  header: string[],
  ndjson: Record<string, unknown>[],
  records: Record<string, string>[],
): void {
  for (const row of ndjson) {
    for (const key of Object.keys(row)) expect(header, `${name}.${key}`).toContain(key)
  }
  const first = new Map(Object.entries(ndjson[0] ?? {}))
  const firstCsv = new Map(Object.entries(records[0] ?? {}))
  if (first.size === 0) return
  expect([...firstCsv.keys()]).toEqual(header)
  const key = header.find((c) => {
    const v = first.get(c)
    return typeof v === 'string' && !/^[=+\-@\t\r]/.test(v)
  })
  if (key !== undefined) expect(firstCsv.get(key)).toBe(first.get(key))
}
