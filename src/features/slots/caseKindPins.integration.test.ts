import '@/test/panelForm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { bindingsOfCase } from '@/features/slots/caseBindings'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  appealCasesOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { bindSlot } from '@/test/packSuite/fitCheckMoves'
import { XX_APPEAL_BODY_SLOT, XX_APPEAL_SLOT } from '@/test/packs/xx/appealSlot'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_APPEAL_SLOT)
  permit = await issuedPermitOn(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function bindToReviewPanel(): Promise<void> {
  const bound = await bindSlot(
    handle.db,
    world,
    { [XX_APPEAL_BODY_SLOT]: 'review_panel' },
    '2026-12-01',
  )
  expect(bound).toEqual({ error: null })
}

async function fileAppeal(filedOn: string): Promise<CaseRef> {
  const steps = issuanceSteps(handle.db, world)
  expect(await steps.recordAppealForm(permit, filedOn)).toMatchObject({ ok: true })
  const [appeal] = await appealCasesOf(handle.db, permit)
  return { kind: 'appeal', id: appeal?.id ?? '' }
}

async function pinsOf(ref: CaseRef) {
  return (await bindingsOfCase(handle.db, ref)).map((b) => [b.slotKey, b.boardId, b.source])
}

describe('town slot bindings on a case that is not an application', () => {
  it('pins the binding in force when an appeal opens', async () => {
    await bindToReviewPanel()
    const appeal = await fileAppeal('2027-03-10')
    const pinned = await bindingsOfCase(handle.db, appeal)
    expect(pinned.map((b) => [b.slotKey, b.boardId, b.source, b.boundOn])).toEqual([
      [XX_APPEAL_BODY_SLOT, world.reviewPanelId, 'town', '2027-03-10'],
    ])
  })

  it('pins an open appeal when the town publishes its first binding', async () => {
    const appeal = await fileAppeal('2027-03-10')
    expect(await pinsOf(appeal)).toEqual([])
    await bindToReviewPanel()
    expect(await pinsOf(appeal)).toEqual([[XX_APPEAL_BODY_SLOT, world.reviewPanelId, 'town']])
  })

  it('offers the pinned slot as the decider on the appeal panel', async () => {
    await bindToReviewPanel()
    const appeal = await fileAppeal('2027-03-10')
    const [binding] = await bindingsOfCase(handle.db, appeal)
    const panel = await loadCasePanel(handle.db, appeal, world.staff, signal, at('2027-03-20'))
    const dismiss = panel?.moves.find((m) => m.transitionKey === 'dismiss')
    expect(dismiss?.deciders.map((d) => (d.kind === 'slot' ? d.bindingId : d.kind))).toEqual([
      binding?.id,
    ])
  })
})
