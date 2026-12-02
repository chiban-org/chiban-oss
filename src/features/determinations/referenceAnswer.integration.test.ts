import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { answerFor } from '@/features/determinations/answers'
import { determinationViewsFor } from '@/features/determinations/panelView'
import { recordDetermination } from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_REFERENCE_DETERMINATION,
  XX_REFERENCE_DETERMINATION_KEY,
} from '@/test/packs/xx/referenceDetermination'
import { err, ok } from '@/types/result'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld
let appId: string

beforeAll(() => {
  setActivePackForTest(XX_REFERENCE_DETERMINATION)
})
afterAll(() => {
  setActivePackForTest(null)
})
beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, {
    pack: XX_REFERENCE_DETERMINATION,
    classificationKey: 'xx.board_variance',
  })
  appId = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-02')
})
afterEach(async () => {
  await handle.drop()
})

const record = (input: { answer: string; reference: string | null }) =>
  recordDetermination(
    handle.db,
    world.staff,
    {
      applicationId: appId,
      key: XX_REFERENCE_DETERMINATION_KEY,
      reason: '',
      supplierKey: null,
      ...input,
    },
    signal,
  )

const panel = async () => {
  const [view] = await determinationViewsFor(
    handle.db,
    appId,
    [XX_REFERENCE_DETERMINATION_KEY],
    signal,
  )
  if (view === undefined) throw new Error('no determination view')
  return view
}

describe('a determination answer that requires a reference', () => {
  it('requires and stores a reference on a pack determination answer', async () => {
    expect(await record({ answer: 'state_approved', reference: '' })).toEqual(
      err('reference_required'),
    )
    expect(await record({ answer: 'state_approved', reference: 'SA-17' })).toEqual(ok(undefined))
    expect((await answerFor(handle.db, appId, XX_REFERENCE_DETERMINATION_KEY))?.reference).toBe(
      'SA-17',
    )
    const view = await panel()
    expect(view.recordedText).toContain('Reference: SA-17.')
    expect(view.current.reference).toBe('SA-17')
  })

  it('stores no reference for an answer that does not ask for one', async () => {
    expect(await record({ answer: 'not_required', reference: 'ignored' })).toEqual(ok(undefined))
    expect((await answerFor(handle.db, appId, XX_REFERENCE_DETERMINATION_KEY))?.reference).toBe(
      null,
    )
  })
})
