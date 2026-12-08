import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { viewableCasePanel } from '@/features/lifecycle/panel/viewableCasePanel'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { publishParityType } from '@/test/applicationParity'
import { makeTestDb, type TestDb } from '@/test/db'
import { slotInspection } from '@/test/inspectionFixtures'
import { XX_PACK } from '@/test/packs/xx/index'
import { postMoveForm } from '@/test/panelForm'
import { staffWith } from '@/test/staffUsers'
import { issuedPermit } from '@/test/suspensionStory'

const signal = new AbortController().signal
const NOW = new Date('2027-05-04T15:00:00Z')

function withVisitNote(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.caseKind !== 'inspection') return lifecycle
  return {
    ...lifecycle,
    transitions: [
      ...lifecycle.transitions,
      {
        key: 'note_visit',
        label: 'Note a site visit',
        from: 'scheduled',
        to: 'scheduled',
        action: { type: 'staff_action' },
        actors: ['official'],
      },
    ],
  }
}

const XX_INSPECTION_VISIT_NOTE: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map(withVisitNote),
  },
}

let handle: TestDb
let world: AppLifecycleWorld
let inspector: Actor
let finance: Actor

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_INSPECTION_VISIT_NOTE)
  await publishParityType(handle.db, world)
  inspector = await staffWith(handle.db, ['inspector'])
  finance = await staffWith(handle.db, ['finance'])
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

let slot = 540

async function booked(): Promise<CaseRef> {
  const permitId = await issuedPermit(handle.db, world)
  slot += 61
  const id = await slotInspection(handle.db, permitId, inspector.userId, {
    date: '2027-05-04',
    startMinute: slot,
  })
  return { kind: 'inspection', id }
}

async function noteVisit(actor: Actor, ref: CaseRef) {
  const row = await loadCaseRow(handle.db, ref)
  return await postMoveForm(handle.db, actor, {
    ref,
    transitionKey: 'note_visit',
    rowVersion: row?.rowVersion ?? 0,
    values: { acted_on: '2027-05-04' },
    now: NOW,
  })
}

describe('the generic panel of an inspection', () => {
  it('shows the owned moves as pointers to the inspection page', async () => {
    const panel = await viewableCasePanel(handle.db, await booked(), inspector, signal)
    const moves = panel === null || panel === 'forbidden' ? [] : panel.moves
    expect(
      moves
        .filter((m) => m.ownedBy !== undefined)
        .map((m) => m.transitionKey)
        .sort(),
    ).toEqual(['book', 'cancel', 'record_fail', 'record_pass'])
  })

  it('records a pack move with no purpose for an inspector', async () => {
    const ref = await booked()
    expect(await noteVisit(inspector, ref)).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: 'scheduled', rowVersion: 2 })
  })

  it('refuses it to staff without the inspection capability', async () => {
    const ref = await booked()
    expect(await noteVisit(finance, ref)).toMatchObject({ ok: false })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ rowVersion: 1 })
  })
})
