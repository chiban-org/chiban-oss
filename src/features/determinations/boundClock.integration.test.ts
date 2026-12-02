import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { loadBoardPanel } from '@/features/boards/panelData'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  boardTypeBody,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  WETLAND_KEY,
  WETLAND_REVIEW_KEY,
  xxWetlandBoundClockPack,
} from '@/test/packs/xx/wetlandLead'

const signal = new AbortController().signal
const VARIANCE = 'xx.board_variance'
const pack = xxWetlandBoundClockPack()
let handle: TestDb
let world: BoardWorld

beforeAll(() => {
  setActivePackForTest(pack)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack, classificationKey: VARIANCE })
})
afterEach(async () => {
  await handle.drop()
})

async function bindReview(bound: boolean) {
  const body = boardTypeBody(VARIANCE, world.zbaTypeKey, 'VAR', {}, pack)
  await saveAndPublish(handle.db, world.admin, 'application_type', world.zbaTypeKey, {
    ...body,
    bindings: bound ? [...body.bindings, WETLAND_REVIEW_KEY] : body.bindings,
  })
}

async function record(applicationId: string) {
  return await recordDetermination(
    handle.db,
    world.staff,
    { applicationId, key: WETLAND_KEY, answer: 'inside', reason: '', supplierKey: null },
    signal,
  )
}

async function formKeys(applicationId: string) {
  const panel = await loadBoardPanel(handle.db, world.staff, applicationId, signal)
  return panel?.determinations.map((d) => d.key)
}

describe('a determination named only by a clock the town binds', () => {
  it('is offered and recorded when the town binds the clock', async () => {
    await bindReview(true)
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    expect(await record(id)).toEqual({ ok: true, value: undefined })
    expect(await formKeys(id)).toEqual([WETLAND_KEY])
  })

  it('is neither offered nor recorded when the town does not bind the clock', async () => {
    await bindReview(false)
    const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
    expect(await formKeys(id)).toEqual([])
    expect(await record(id)).toEqual({ ok: false, error: 'not_applicable_to_application' })
  })
})
