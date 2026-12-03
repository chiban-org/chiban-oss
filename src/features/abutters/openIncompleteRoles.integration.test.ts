import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { abutterLists } from '@/db/schema'
import { openIncomplete, type StoredIncomplete } from '@/features/abutters/draft'
import { generateList } from '@/features/abutters/lists'
import type { IncompleteReason } from '@/features/abutters/types'
import { type BoardWorld, publishRegionalContacts, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { LIST_NOW, type ListWorld, prepareListWorld } from '@/test/listFixtures'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld
let lw: ListWorld

const NEIGHBOUR_MISSING: IncompleteReason = {
  code: 'neighboring_authority_missing',
  detail: 'No abutting jurisdiction is recorded.',
  role: 'municipal_reviewing_authority',
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  await publishRegionalContacts(handle.db, world)
  lw = await prepareListWorld(handle.db, world)
})
afterEach(async () => {
  await handle.drop()
})

describe('a resolver reason that names a role and no parcel', () => {
  it('stays open on the draft list', async () => {
    const made = await generateList(
      handle.db,
      world.staff,
      { applicationId: lw.applicationId },
      signal,
      LIST_NOW,
    )
    if (!made.ok) throw new Error(JSON.stringify(made.error))
    const [row] = await handle.db
      .select()
      .from(abutterLists)
      .where(eq(abutterLists.id, made.value.listId))
    const stored = row?.incomplete as StoredIncomplete
    await handle.db
      .update(abutterLists)
      .set({ incomplete: { ...stored, resolver: [...stored.resolver, NEIGHBOUR_MISSING] } })
      .where(eq(abutterLists.id, made.value.listId))
    const open = await handle.db.transaction((tx) => openIncomplete(tx, made.value.listId))
    expect(open).toContainEqual(NEIGHBOUR_MISSING)
  })
})
