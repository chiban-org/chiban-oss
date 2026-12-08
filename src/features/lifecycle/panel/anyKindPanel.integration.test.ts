import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { insertFixtureCase, lifecycleKindFixture } from '@/test/lifecycleKindFixtures'
import { XX_PROMPTLY_PACK } from '@/test/packs/xx/promptlyRules'
import { postMoveForm, submitPanelForm } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import { promptlyRequest } from '@/test/promptlyFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
const RESPONSE_COPY = 'Record the response from the request page.'

const probe = lifecycleKindFixture('records_request')
const RECORDS: Lifecycle = {
  ...probe,
  transitions: [
    ...probe.transitions,
    {
      key: 'resolve',
      label: 'Resolve',
      from: 'a',
      to: 'b',
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'respond',
    },
    {
      key: 'shut',
      label: 'Shut',
      from: 'a',
      to: 'b',
      action: { type: 'staff_action' },
      actors: ['official'],
      purpose: 'close_shell',
    },
  ],
}

let handle: TestDb
let staff: Actor

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function caseRowOf(ref: CaseRef) {
  return await loadCaseRow(handle.db, ref)
}

describe('the panel of a records request', () => {
  let recordsRef: CaseRef
  let inspectorOnly: Actor

  beforeEach(async () => {
    recordsRef = await insertFixtureCase(handle.db, RECORDS)
    staff = await staffActor(handle.db, 'staff')
    inspectorOnly = await staffActor(handle.db, 'inspector')
    await handle.db.transaction((tx) =>
      openCase(
        tx,
        staff,
        { case: recordsRef, onDate: d('2027-01-05'), expectedRowVersion: 1 },
        signal,
        at('2027-01-05'),
      ),
    )
  })

  it('builds the panel for a records request fixture', async () => {
    const view = await loadCasePanel(handle.db, recordsRef, staff, signal, at('2027-01-06'))
    expect(view).toMatchObject({ state: { key: 'a', category: 'open', label: 'A' } })
    const finish = view?.moves.find((m) => m.transitionKey === 'finish')
    expect(finish).toBeDefined()
    expect(finish).not.toHaveProperty('ownedBy')
    expect(view?.moves.find((m) => m.transitionKey === 'resolve')).toMatchObject({
      ownedBy: RESPONSE_COPY,
    })
  })

  it('offers no move to a viewer without the kind recorder', async () =>
    expect(
      (await loadCasePanel(handle.db, recordsRef, inspectorOnly, signal, at('2027-01-06')))?.moves,
    ).toEqual([]))

  it('records a purpose-less move through the form', async () => {
    expect(
      await submitPanelForm(
        handle.db,
        staff,
        recordsRef,
        'finish',
        { acted_on: '2027-01-06' },
        at('2027-01-06'),
      ),
    ).toMatchObject({ ok: true })
    expect(await caseRowOf(recordsRef)).toMatchObject({ state: 'b' })
  })

  it('refuses an owned move on the generic action and records nothing', async () => {
    expect(
      await postMoveForm(handle.db, staff, {
        ref: recordsRef,
        transitionKey: 'resolve',
        rowVersion: 2,
        values: { acted_on: '2027-01-06' },
        now: at('2027-01-06'),
      }),
    ).toMatchObject({ ok: false, error: RESPONSE_COPY })
    expect(await caseRowOf(recordsRef)).toMatchObject({ state: 'a', rowVersion: 2 })
  })

  it('refuses an engine-only move on the generic action and records nothing', async () => {
    const { errorCopy } = await import('@/server/actionRunner')
    expect(
      await postMoveForm(handle.db, staff, {
        ref: recordsRef,
        transitionKey: 'shut',
        rowVersion: 2,
        values: { acted_on: '2027-01-06' },
        now: at('2027-01-06'),
      }),
    ).toMatchObject({ ok: false, error: errorCopy('invalid_transition') })
    expect(await caseRowOf(recordsRef)).toMatchObject({ state: 'a', rowVersion: 2 })
  })
})

describe('the clocks of a records request', () => {
  it('shows a clock with no due date', async () => {
    setActivePackForTest(XX_PROMPTLY_PACK)
    staff = (await setupEnforcementWorld(handle.db)).staff
    const promptlyRef = await promptlyRequest(handle.db, staff, d('2027-01-05'))
    expect(
      (await loadCasePanel(handle.db, promptlyRef, staff, signal, at('2027-01-06')))?.clocks,
    ).toContainEqual({
      label: 'Records request answered promptly',
      due: null,
      target: '2027-01-19',
      status: 'running',
    })
  })
})
