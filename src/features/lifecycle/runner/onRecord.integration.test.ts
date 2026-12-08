import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { JOB_NAMES } from '@/constants/jobNames'
import { clocks } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_PROMPTLY_PACK } from '@/test/packs/xx/promptlyRules'
import { submitPanelForm } from '@/test/panelForm'
import { promptlyRequest, XX_PROMPTLY_KEY } from '@/test/promptlyFixtures'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (s: string) => new Date(`${s}T16:00:00Z`)
const BY_LAW: DeciderRef = { kind: 'reserved', actor: 'operation_of_law' }

let handle: TestDb
let staff: Actor
let inspectorOnly: Actor
let request: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(XX_PROMPTLY_PACK)
  const world = await setupEnforcementWorld(handle.db)
  staff = world.staff
  inspectorOnly = world.inspector
  request = await promptlyRequest(handle.db, staff, d('2027-01-05'))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function lastMoveOf(ref: CaseRef) {
  return (await caseTransitionsFor(handle.db, ref)).at(-1)
}

async function clockOf(ref: CaseRef, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(
      and(eq(clocks.caseKind, ref.kind), eq(clocks.caseId, ref.id), eq(clocks.ruleKey, ruleKey)),
    )
  return row
}

async function moveAs(
  ref: CaseRef,
  move: { key: string; on: string; payload?: Record<string, unknown> },
  who: { actor: AnyActor; decidedBy: DeciderRef },
) {
  const row = await loadCaseRow(handle.db, ref)
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey: move.key,
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: move.payload ?? { acted_on: move.on },
        effectiveOn: d(move.on),
        decidedBy: who.decidedBy,
        recordedBy: who.actor,
      },
      signal,
      at(move.on),
    ),
  )
}

async function recordDeemedDenial(
  ref: CaseRef,
  on: string,
  options: { actor?: AnyActor; payload?: Record<string, unknown> } = {},
) {
  const moved = await moveAs(
    ref,
    {
      key: 'deemed_denied',
      on,
      ...(options.payload === undefined ? {} : { payload: options.payload }),
    },
    { actor: options.actor ?? staff, decidedBy: BY_LAW },
  )
  return moved.ok ? { error: null } : { error: moved.error }
}

describe('a by-law move the town records', () => {
  it('records the deemed denial while the promptly clock runs, through the form', async () => {
    expect(
      await submitPanelForm(
        handle.db,
        staff,
        request,
        'deemed_denied',
        { acted_on: '2027-02-01' },
        at('2027-02-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await lastMoveOf(request)).toMatchObject({
      toState: 'denied',
      effectiveOn: '2027-02-01',
      decidedBy: BY_LAW,
      recordedBy: staff.userId,
    })
    expect(await clockOf(request, XX_PROMPTLY_KEY)).toMatchObject({ status: 'lapsed' })
  })

  it('refuses it once the request was answered', async () => {
    await moveAs(
      request,
      { key: 'respond', on: '2027-01-12' },
      { actor: staff, decidedBy: { kind: 'person', userId: staff.userId } },
    )
    expect((await recordDeemedDenial(request, '2027-02-01')).error).toBe('invalid_transition')
  })

  it('refuses it to a recorder without the kind capability', async () =>
    expect((await recordDeemedDenial(request, '2027-02-01', { actor: inspectorOnly })).error).toBe(
      'forbidden',
    ))

  it('refuses it to the system recorder', async () =>
    expect(
      (
        await recordDeemedDenial(request, '2027-02-01', {
          actor: { kind: 'system', job: JOB_NAMES.CLOCKS_DAILY },
        })
      ).error,
    ).toBe('forbidden'))

  it('refuses it once the clock no longer runs', async () => {
    await handle.db
      .update(clocks)
      .set({ status: 'met' })
      .where(and(eq(clocks.caseId, request.id), eq(clocks.ruleKey, XX_PROMPTLY_KEY)))
    expect((await recordDeemedDenial(request, '2027-02-01')).error).toBe('condition_unmet')
  })

  it('leaves the clock running when the move is refused after admission', async () => {
    expect(
      (await recordDeemedDenial(request, '2027-02-01', { payload: { acted_on: '2027-01-31' } }))
        .error,
    ).toBe('payload_invalid')
    expect(await clockOf(request, XX_PROMPTLY_KEY)).toMatchObject({ status: 'running' })
  })

  it('never fires it from the sweep', async () => {
    await handle.db
      .update(clocks)
      .set({
        lengthUnit: 'days',
        lengthValue: 5,
        computedDue: '2027-01-12',
        currentDue: '2027-01-12',
      })
      .where(and(eq(clocks.caseId, request.id), eq(clocks.ruleKey, XX_PROMPTLY_KEY)))
    const swept = await handle.db.transaction((tx) =>
      sweepLifecycleOutcomes(tx, d('2028-01-05'), signal, at('2028-01-05')),
    )
    expect(swept).toEqual({ fired: [], noOutcome: [], feesDeferred: [], failures: [] })
    expect(await loadCaseRow(handle.db, request)).toMatchObject({ state: 'open' })
  })
})
