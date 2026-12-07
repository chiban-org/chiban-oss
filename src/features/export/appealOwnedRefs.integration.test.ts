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
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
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

function holdLine(sourceKind: string): string {
  return JSON.stringify({
    id: randomUUID(),
    case_kind: 'application',
    case_id: randomUUID(),
    hold_kind: 'xx.stay',
    source_kind: sourceKind,
    source_id: randomUUID(),
    placed_on: '2027-04-01',
    released_on: null,
    placed_by_transition_id: null,
    released_by_transition_id: null,
    release_source: null,
    created_at: '2027-04-01T16:00:00Z',
  })
}

async function appealOfNode(db: Db, nodeId: string): Promise<string> {
  const [node] = await db
    .select({ appealId: appealNodes.appealId })
    .from(appealNodes)
    .where(eq(appealNodes.id, nodeId))
  return node?.appealId ?? ''
}

async function linksFrom(db: Db, appealId: string) {
  return await db
    .select({ id: caseLinks.id })
    .from(caseLinks)
    .where(and(eq(caseLinks.fromKind, 'appeal'), eq(caseLinks.fromId, appealId)))
}

async function restore(dir: string): Promise<void> {
  await handle.db.transaction((tx) => insertAllEntities(tx, dir, signal))
}

describe('restoring appeal-owned lifecycle rows', () => {
  it('refuses an event owned by an appeal the archive does not hold', async () => {
    const dir = await archiveDir({ case_events: [appealEventLine(randomUUID())] })
    await expect(restore(dir)).rejects.toMatchObject({ refs: ['case_events.case_id (appeal)'] })
  })

  it('refuses a hold whose source case of any kind the archive does not hold', async () => {
    const dir = await archiveDir({ case_holds: CASE_KINDS.map(holdLine) })
    const refused = await restore(dir).then(
      () => [],
      (e: { refs?: string[] }) => e.refs ?? [],
    )
    expect(refused.filter((r) => r.startsWith('case_holds.source_id'))).toEqual(
      CASE_KINDS.map((kind) => `case_holds.source_id (${kind})`),
    )
  })

  it('refuses a notice set member naming an application the archive does not hold', async () => {
    const setId = randomUUID()
    const set = JSON.stringify({
      id: setId,
      subject_kind: 'hearing',
      subject_id: randomUUID(),
      application_id: null,
      owner_case_kind: null,
      owner_case_id: null,
      anchor_date: '2027-04-14',
      inherited_from: null,
      abutter_list_id: null,
      no_applicable_requirements: false,
      created_at: '2027-04-01T16:00:00Z',
    })
    const member = JSON.stringify({ notice_set_id: setId, application_id: randomUUID() })
    const dir = await archiveDir({ notice_sets: [set], notice_set_members: [member] })
    const refused = await restore(dir).then(
      () => [],
      (e: { refs?: string[] }) => e.refs ?? [],
    )
    expect(refused).toEqual(['notice_set_members.application_id'])
  })

  it('restores a court petition link from its appeal case', async () => {
    const world = await setupHookWorld(handle.db)
    const fired = await hookSteps(handle.db, world).firedGrant('2027-06-08')
    const petition = await addAppealNode(
      handle.db,
      world.staff,
      { parentId: fired.nodeId, kind: 'court_petition', occurredOn: '2027-06-12' as CivilDate },
      signal,
      new Date('2027-06-13T16:00:00Z'),
    )
    const appealId = petition.ok ? await appealOfNode(handle.db, petition.value.nodeId) : ''
    expect(await linksFrom(handle.db, appealId)).toHaveLength(1)
    const zip = await buildZip(handle.db, getObjectStore(), signal)
    const { target, store } = await freshTarget()
    try {
      expect(await importArchive(target.db, store, sourceOf(zip), signal)).toMatchObject({
        ok: true,
      })
      expect(await linksFrom(target.db, appealId)).toHaveLength(1)
    } finally {
      await target.drop()
    }
  }, 120_000)

  it('refuses a link whose appeal end is a decision node rather than an appeal', async () => {
    const world = await setupHookWorld(handle.db)
    const fired = await hookSteps(handle.db, world).firedGrant('2027-06-08')
    await handle.db.insert(caseLinks).values({
      linkKind: 'court_petition',
      fromKind: 'appeal',
      fromId: fired.nodeId,
      toKind: 'application',
      toId: fired.ref.id,
      createdOn: '2027-06-12',
    })
    const zip = await buildZip(handle.db, getObjectStore(), signal)
    const { target, store } = await freshTarget()
    try {
      expect(await importArchive(target.db, store, sourceOf(zip), signal)).toMatchObject({
        ok: false,
      })
    } finally {
      await target.drop()
    }
  }, 120_000)
})
