import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase } from '@/test/hookWorld'
import { at16, type LifecycleWorld, move, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import {
  XX_DISQUALIFICATION,
  XX_DQ_STAFF_DECIDE,
  XX_DQ_TYPE,
  XX_DQ_TYPE_KEY,
} from '@/test/packs/xx/disqualification'
import { submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { recordDisqualification } from './store'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef
let official: Actor
let clerk: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DISQUALIFICATION)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_DQ_TYPE_KEY, XX_DQ_TYPE)
  ref = await openHookCase(handle.db, world, '2027-03-02', XX_DQ_TYPE_KEY)
  official = await staffActor(handle.db, 'staff')
  clerk = await staffActor(handle.db, 'staff')
  await move(handle.db, world, ref, 'take_up', {}, '2027-03-05')
  await handle.db.transaction((tx) =>
    recordDisqualification(
      tx,
      world.staff,
      {
        case: ref,
        userId: official.userId,
        ground: 'Owns an abutting lot',
        kind: 'recused',
        recordedOn: '2027-04-12' as CivilDate,
      },
      signal,
    ),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a decision made before its official was disqualified', () => {
  it('offers that official in the decider picker', async () => {
    const panel = await loadCasePanel(handle.db, ref, clerk, signal, at16('2027-04-14'))
    const decide = panel?.moves.find((m) => m.transitionKey === XX_DQ_STAFF_DECIDE)
    expect(decide?.deciders.map((d) => d.userId)).toContain(official.userId)
  })

  it('records it through the form with that official as the decider', async () => {
    const sent = await submitPanelForm(
      handle.db,
      clerk,
      ref,
      XX_DQ_STAFF_DECIDE,
      { acted_on: '2027-04-10', outcome: 'approve' },
      at16('2027-04-14'),
      { decidedBy: official.userId },
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      decidedBy: { kind: 'person', userId: official.userId },
      effectiveOn: '2027-04-10',
    })
  })
})
