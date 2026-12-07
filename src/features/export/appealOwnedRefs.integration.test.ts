import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { appealNodes, caseLinks } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import { EXPORT_ENTITIES } from '@/features/export/entities'
import { importArchive } from '@/features/export/importArchive'
import { insertAllEntities } from '@/features/export/insertEntities'
import { setActivePackForTest } from '@/features/packs/registry'
import { getObjectStore } from '@/features/storage/objectStore'
import { makeTestDb, type TestDb } from '@/test/db'
import { hookSteps } from '@/test/hookCaseSteps'
import { setupHookWorld } from '@/test/hookWorld'
import { buildZip, freshTarget, sourceOf } from '@/test/roundTrip'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function archiveDir(files: Record<string, string[]> = {}): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'appeal-refs-'))
  for (const entity of EXPORT_ENTITIES) {
    const lines = files[entity.name] ?? []
    await writeFile(join(dir, `${entity.name}.ndjson`), lines.map((l) => `${l}\n`).join(''))
  }
  return dir
}

function appealEventLine(appealId: string): string {
  return JSON.stringify({
    id: randomUUID(),
    seq: 1,
    case_kind: 'appeal',
    case_id: appealId,
    event_key: 'received',
    effective_on: '2027-04-01',
    source: 'reserved',
    source_id: null,
    payload: {},
    delivered_from: null,
    recorded_at: '2027-04-01T16:00:00Z',
  })
}

async function linksFromNode(db: Db, nodeId: string) {
  return await db
    .select({ id: caseLinks.id })
    .from(caseLinks)
    .innerJoin(appealNodes, eq(appealNodes.id, caseLinks.fromId))
    .where(and(eq(caseLinks.fromKind, 'appeal'), eq(appealNodes.id, nodeId)))
}

async function restore(dir: string): Promise<void> {
  await handle.db.transaction((tx) => insertAllEntities(tx, dir, signal))
}

describe('restoring appeal-owned lifecycle rows', () => {
  it('refuses an event owned by an appeal the archive does not hold', async () => {
    const dir = await archiveDir({ case_events: [appealEventLine(randomUUID())] })
    await expect(restore(dir)).rejects.toMatchObject({ refs: ['case_events.case_id (appeal)'] })
  })

  it('restores a court petition link whose appeal end is a petition node', async () => {
    const world = await setupHookWorld(handle.db)
    const fired = await hookSteps(handle.db, world).firedGrant('2027-06-08')
    const petition = await addAppealNode(
      handle.db,
      world.staff,
      { parentId: fired.nodeId, kind: 'court_petition', occurredOn: '2027-06-12' as CivilDate },
      signal,
      new Date('2027-06-13T16:00:00Z'),
    )
    const petitionId = petition.ok ? petition.value.nodeId : ''
    expect(await linksFromNode(handle.db, petitionId)).toHaveLength(1)
    const zip = await buildZip(handle.db, getObjectStore(), signal)
    const { target, store } = await freshTarget()
    try {
      expect(await importArchive(target.db, store, sourceOf(zip), signal)).toMatchObject({
        ok: true,
      })
      expect(await linksFromNode(target.db, petitionId)).toHaveLength(1)
    } finally {
      await target.drop()
    }
  }, 120_000)
})
