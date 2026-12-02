import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { exportsTable, exportTargets } from '@/db/schema'
import { runIncremental } from '@/features/export/incremental'
import { type ExportManifest, manifestSchema } from '@/features/export/manifest'
import { createLocalFsTarget } from '@/features/export/targets/localFs'
import type { StorageTarget } from '@/features/export/targets/types'
import { getObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedFormats, seedTown } from '@/test/parcels'

const signal = new AbortController().signal
const store = getObjectStore()
const CITATION_ENTITIES = [
  'citation_fine_schedule',
  'citations',
  'citation_final_orders',
  'citation_hearings',
]
let handle: TestDb
let target: StorageTarget
let targetId = ''

beforeAll(async () => {
  handle = await makeTestDb()
  await seedFormats(handle.db)
  await seedTown(handle.db)
  const root = await mkdtemp(join(tmpdir(), 'chiban-citation-upgrade-'))
  target = createLocalFsTarget({ root })
  const [row] = await handle.db
    .insert(exportTargets)
    .values({ kind: 'local_fs', name: 'Town server', settings: { root }, dayOfMonth: 2 })
    .returning({ id: exportTargets.id })
  targetId = row?.id ?? ''
}, 120_000)
afterAll(async () => {
  await handle.drop()
})

function asBeforeTheUpgrade(manifest: ExportManifest): ExportManifest {
  return {
    ...manifest,
    entities: manifest.entities
      .filter((e) => !CITATION_ENTITIES.includes(e.name))
      .map((e) => (e.name === 'enforcement_fines' ? { ...e, sha256: '0'.repeat(64) } : e)),
  }
}

describe('the first incremental export after the citation upgrade', () => {
  it('runs on a base manifest written before the citation tables existed', async () => {
    const first = await runIncremental(
      handle.db,
      store,
      target,
      targetId,
      new Date('2026-11-02T15:00:00Z'),
      signal,
    )
    expect(first.ok, JSON.stringify(first)).toBe(true)
    const [base] = await handle.db
      .select()
      .from(exportsTable)
      .where(eq(exportsTable.targetId, targetId))
    const old = asBeforeTheUpgrade(manifestSchema.parse(base?.manifest))
    await handle.db
      .update(exportsTable)
      .set({ manifest: old })
      .where(eq(exportsTable.id, base?.id ?? ''))
    const after = await runIncremental(
      handle.db,
      store,
      target,
      targetId,
      new Date('2026-12-02T15:00:00Z'),
      signal,
    )
    expect(after.ok, JSON.stringify(after)).toBe(true)
    if (after.ok) expect(after.value.entitiesWritten).toBe(CITATION_ENTITIES.length + 1)
  })
})
