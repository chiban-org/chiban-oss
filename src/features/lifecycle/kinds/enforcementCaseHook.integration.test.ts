import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { attachComplaint } from '@/features/enforcement/complaintAttach'
import { recordComplaint } from '@/features/enforcement/complaints'
import { recordFinding } from '@/features/enforcement/findings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ActionResult } from '@/server/actionRunner'
import { closureLockFirst } from '@/test/caseLockRace'
import { citationWorld, issuedCitation } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at,
  caseRowOf,
  caseWithFinding,
  findingOn,
  investigatingCase,
  lastMoveOf,
  openedCase,
  resolvedCase,
  systemEventsOf,
  withCaseClosedSeries,
  withdrawn,
} from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { postAction, postMoveForm, submitPanelForm } from '@/test/panelForm'
import type { Result } from '@/types/result'
import { ENFORCEMENT_CASE_OWNERS } from './enforcementCase'

const { closeCaseAction } = await import('@/app/(staff)/staff/enforcement/actions')
const signal = new AbortController().signal
let handle: TestDb
let officer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  setActivePackForTest(withCaseClosedSeries(XX_PACK))
  officer = (await setupEnforcementWorld(handle.db)).staff
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function asResult(sent: Promise<ActionResult>): Promise<Result<unknown, string>> {
  const result = await sent
  return result.ok ? { ok: true, value: result } : { ok: false, error: result.error }
}

function ownedCopy(purpose: 'close'): string {
  const copy = ENFORCEMENT_CASE_OWNERS.get(purpose)
  if (copy === undefined) throw new Error('no owner copy')
  return copy
}

describe('the enforcement case hook on xx', () => {
  it('opens a case at intake with received logged', async () => {
    const ref = await openedCase(handle.db, officer, '2027-02-01')
    expect(await caseRowOf(handle.db, ref)).toMatchObject({
      state: 'intake',
      stateCategory: 'intake',
      status: 'intake',
      lifecycleKey: 'xx.enforcement',
      rowVersion: 1,
    })
  })

  it('records a violation through the panel only with a finding on the case', async () => {
    const ref = await investigatingCase(handle.db, officer, '2027-02-01')
    expect(
      await submitPanelForm(
        handle.db,
        officer,
        ref,
        'find_violation',
        { acted_on: '2027-02-05' },
        at('2027-02-05'),
      ),
    ).toMatchObject({ ok: false })
    await recordFinding(handle.db, officer, findingOn(ref, '2027-02-05'), signal, at('2027-02-05'))
    expect(await caseRowOf(handle.db, ref)).toMatchObject({ state: 'violation_found' })
    expect(await lastMoveOf(handle.db, ref)).toMatchObject({ transitionKey: 'find_violation' })
  })

  it('closes through the close form with a reason and records the closure', async () => {
    const ref = await resolvedCase(handle.db, officer, '2027-03-01')
    const { rowVersion } = await caseRowOf(handle.db, ref)
    expect(
      await postAction(
        handle.db,
        officer,
        closeCaseAction,
        {
          caseId: ref.id,
          expectedRowVersion: String(rowVersion),
          reason: 'Corrected',
          closedOn: '2027-04-01',
        },
        at('2027-04-01'),
      ),
    ).toMatchObject({ ok: true })
    expect(await caseRowOf(handle.db, ref)).toMatchObject({
      state: 'closed',
      closedOn: '2027-04-01',
      closureReason: 'Corrected',
    })
    expect(await systemEventsOf(handle.db, ref)).toContainEqual(
      expect.objectContaining({ kind: 'case_closed', occurredOn: '2027-04-01' }),
    )
  })

  it('refuses a close without a reason on the close form', async () => {
    const ref = await resolvedCase(handle.db, officer, '2027-03-01')
    expect(
      await postAction(
        handle.db,
        officer,
        closeCaseAction,
        { caseId: ref.id, expectedRowVersion: '4', reason: '', closedOn: '2027-04-01' },
        at('2027-04-01'),
      ),
    ).toMatchObject({ ok: false })
    expect(await caseRowOf(handle.db, ref)).toMatchObject({ state: 'resolved' })
  })

  it('refuses the close on the generic action', async () => {
    const ref = await resolvedCase(handle.db, officer, '2027-03-01')
    expect(
      await postMoveForm(handle.db, officer, {
        ref,
        transitionKey: 'close',
        rowVersion: 4,
        values: { acted_on: '2027-04-01' },
        now: at('2027-04-01'),
      }),
    ).toMatchObject({ ok: false, error: ownedCopy('close') })
  })

  it('resolves through the panel', async () => {
    const { ref } = await caseWithFinding(handle.db, officer, '2027-03-01')
    expect(
      await submitPanelForm(
        handle.db,
        officer,
        ref,
        'resolve',
        { acted_on: '2027-03-20' },
        at('2027-03-20'),
      ),
    ).toMatchObject({ ok: true })
    expect(await caseRowOf(handle.db, ref)).toMatchObject({ state: 'resolved', status: 'resolved' })
  })

  it('returns to investigation when the last finding is withdrawn', async () => {
    const { ref, findingId } = await caseWithFinding(handle.db, officer, '2027-02-01')
    await withdrawn(handle.db, officer, findingId, at('2027-02-10'))
    expect(await lastMoveOf(handle.db, ref)).toMatchObject({
      transitionKey: 'return_to_investigation',
    })
  })

  it('closes an untouched complaint shell through its move', async () => {
    const complaint = async (location: string) => {
      const made = await recordComplaint(
        handle.db,
        officer,
        {
          channel: 'staff_entry',
          locationText: location,
          description: 'A trailer is parked on the lot.',
          name: 'Pat Neighbor',
        },
        signal,
        at('2027-02-01'),
      )
      if (!made.ok) throw new Error(made.error)
      return made.value
    }
    const target = await complaint('14 Birch Lane')
    const moved = await complaint('14 Birch Lane, rear')
    await attachComplaint(
      handle.db,
      officer,
      { caseId: target.caseId, complaintId: moved.complaintId },
      signal,
      at('2027-02-02'),
    )
    const shell: CaseRef = { kind: 'enforcement_case', id: moved.caseId }
    expect(await lastMoveOf(handle.db, shell)).toMatchObject({ transitionKey: 'close_shell' })
    expect(await caseRowOf(handle.db, shell)).toMatchObject({ state: 'closed', rowVersion: 2 })
  })

  it('waits for an office closure edit before it records a finding', async () => {
    const ref = await investigatingCase(handle.db, officer, '2027-02-01')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      recordFinding(handle.db, officer, findingOn(ref, '2027-02-05'), signal, at('2027-02-05')),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before it opens a case', async () => {
    const { waited, result } = await closureLockFirst(handle.db, null, () =>
      openedCase(handle.db, officer, '2027-02-01').then((ref) => ({ ok: true, value: ref })),
    )
    expect(result).toMatchObject({ ok: true })
    expect(waited).toBe('blocked')
  })

  it('waits for an office closure edit before the close form closes a case', async () => {
    const ref = await resolvedCase(handle.db, officer, '2027-03-01')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      asResult(
        postAction(
          handle.db,
          officer,
          closeCaseAction,
          { caseId: ref.id, expectedRowVersion: '4', reason: 'Corrected', closedOn: '2027-04-01' },
          at('2027-04-01'),
        ),
      ),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before a withdrawal returns the case', async () => {
    const { ref, findingId } = await caseWithFinding(handle.db, officer, '2027-02-01')
    const { waited, free, result } = await closureLockFirst(handle.db, ref, () =>
      withdrawn(handle.db, officer, findingId, at('2027-02-10')).then((value) => ({
        ok: true,
        value,
      })),
    )
    expect(result).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})

describe('the enforcement case hook with a citation', () => {
  it('refuses to resolve while a citation is open, through the panel', async () => {
    setActivePackForTest(withCaseClosedSeries(XX_CITATION))
    const { store } = await makeTestStore()
    const { caseId } = await issuedCitation(handle.db, store, await citationWorld(handle.db))
    const ref: CaseRef = { kind: 'enforcement_case', id: caseId }
    expect(
      await submitPanelForm(
        handle.db,
        officer,
        ref,
        'resolve',
        { acted_on: '2027-03-20' },
        at('2027-03-20'),
      ),
    ).toMatchObject({ ok: false })
    expect(await caseRowOf(handle.db, ref)).toMatchObject({ state: 'violation_found' })
  })
})
