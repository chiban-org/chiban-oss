import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseHolds, clockAdjustments } from '@/db/schema'
import { liveDisclosure } from '@/features/disclosure/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { createProject } from '@/features/projects/projects'
import { makeApplication } from '@/test/applicationFixtures'
import { closureLockFirst } from '@/test/caseLockRace'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at16,
  type LifecycleWorld,
  move,
  setupLifecycleWorld,
  submitAsApplicant,
} from '@/test/lifecycleFixtures'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { XX_SR_TYPE_KEY } from '@/test/packs/xx/lifecycle'
import { XX_SR_DECISION_KEY } from '@/test/packs/xx/lifecycleRules'
import { XX_PETITION_HOLD, XX_PETITION_REACH } from '@/test/packs/xx/vocabulary/ruleReach'
import { submitPanelForm } from '@/test/panelForm'
import { makeParcel } from '@/test/parcels'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld
let petition: CaseRef

async function draftOn(projectId: string, day: string): Promise<CaseRef> {
  const made = await makeApplication(
    handle.db,
    { ...world, projectId },
    {},
    new Date(`${day}T12:00:00Z`),
    XX_SR_TYPE_KEY,
  )
  return { kind: 'application', id: made.applicationId }
}

async function file(ref: CaseRef, day: string) {
  return await submitAsApplicant(handle.db, world, ref.id, new Date(`${day}T12:00:00Z`))
}

async function openOn(projectId: string, day: string): Promise<CaseRef> {
  const ref = await draftOn(projectId, day)
  expect(await file(ref, day)).toMatchObject({ ok: true })
  return ref
}

async function otherParcelProject(): Promise<string> {
  const parcelId = await makeParcel(handle.db, [{ format: 'gis12', value: '007002000000' }])
  const made = await createProject(handle.db, world.applicant, { parcelId, title: 'Barn' }, signal)
  if (!made.ok) throw new TypeError('no project on the second parcel')
  return made.value.projectId
}

async function record(ref: CaseRef, transitionKey: string, on: string) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    transitionKey,
    { acted_on: on },
    at16(on),
  )
}

async function petitionHoldsOn(ref: CaseRef) {
  return await handle.db
    .select({
      sourceKind: caseHolds.sourceKind,
      sourceId: caseHolds.sourceId,
      placedOn: caseHolds.placedOn,
      releasedOn: caseHolds.releasedOn,
    })
    .from(caseHolds)
    .where(
      and(
        eq(caseHolds.caseKind, ref.kind),
        eq(caseHolds.caseId, ref.id),
        eq(caseHolds.holdKind, XX_PETITION_HOLD),
      ),
    )
}

async function decisionClock(ref: CaseRef) {
  const found = (await clocksForCase(handle.db, ref)).find((c) => c.ruleKey === XX_SR_DECISION_KEY)
  if (found === undefined) throw new TypeError('no decision clock')
  return found
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_PETITION_REACH)
  petition = await openOn(world.projectId, '2027-01-20')
  expect(await record(petition, 'file_petition', '2027-02-01')).toMatchObject({ ok: true })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a hold that reaches later cases at the same parcel (Vellmora Permit Act 48)', () => {
  it('holds a case filed later on the parcel until the petition is decided', async () => {
    const later = await openOn(world.projectId, '2027-02-10')
    const elsewhere = await openOn(await otherParcelProject(), '2027-02-10')
    expect(await petitionHoldsOn(later)).toEqual([
      {
        sourceKind: 'application',
        sourceId: petition.id,
        placedOn: '2027-02-10',
        releasedOn: null,
      },
    ])
    expect(await petitionHoldsOn(elsewhere)).toEqual([])
    const { moveRefusal } = await import('@/features/lifecycle/panel/moveRefusals')
    expect(await record(later, 'take_up', '2027-02-15')).toEqual({
      ok: false,
      error: moveRefusal('blocked_by_hold', undefined),
    })
    expect(await record(elsewhere, 'take_up', '2027-02-15')).toMatchObject({ ok: true })
    const paused = await decisionClock(later)
    expect(paused).toMatchObject({ status: 'stopped', currentDue: '2027-03-12' })
    expect(await liveDisclosure(handle.db, later, 'rule')).toBeNull()

    expect(await record(petition, 'resolve_petition', '2027-03-01')).toMatchObject({ ok: true })
    expect(await petitionHoldsOn(petition)).toEqual([
      expect.objectContaining({ releasedOn: '2027-03-01' }),
    ])
    expect(await petitionHoldsOn(later)).toEqual([
      expect.objectContaining({ sourceId: petition.id, releasedOn: '2027-03-01' }),
    ])
    const resumed = await decisionClock(later)
    expect(resumed).toMatchObject({ status: 'running', currentDue: '2027-03-31' })
    const tolled = await handle.db
      .select({ kind: clockAdjustments.kind, days: clockAdjustments.days })
      .from(clockAdjustments)
      .where(eq(clockAdjustments.clockId, resumed.id))
    expect(tolled).toEqual([{ kind: 'tolling', days: 19 }])
    expect((await liveDisclosure(handle.db, later, 'rule'))?.disclosed).toBe(true)
    expect(await record(later, 'take_up', '2027-03-02')).toMatchObject({ ok: true })
  })

  it('releases the later case when the petition closes', async () => {
    const later = await openOn(world.projectId, '2027-02-10')
    expect(await move(handle.db, world, petition, 'abandon', {}, '2027-03-01')).toMatchObject({
      ok: true,
    })
    expect(await petitionHoldsOn(later)).toEqual([
      expect.objectContaining({ sourceId: petition.id, releasedOn: '2027-03-01' }),
    ])
    const resumed = await decisionClock(later)
    expect(resumed).toMatchObject({ status: 'running', currentDue: '2027-03-31' })
    const tolled = await handle.db
      .select({ kind: clockAdjustments.kind, days: clockAdjustments.days })
      .from(clockAdjustments)
      .where(eq(clockAdjustments.clockId, resumed.id))
    expect(tolled).toEqual([{ kind: 'tolling', days: 19 }])
    expect((await liveDisclosure(handle.db, later, 'rule'))?.disclosed).toBe(true)
  })

  it('takes the closure lock before the case it opens and holds', async () => {
    const later = await draftOn(world.projectId, '2027-02-10')
    const race = await closureLockFirst(handle.db, later, async () => {
      const filed = await file(later, '2027-02-10')
      return filed.ok ? { ok: true as const, value: undefined } : { ok: false as const, error: 'x' }
    })
    expect(race).toMatchObject({ waited: 'blocked', free: true, result: { ok: true } })
    expect(await petitionHoldsOn(later)).toHaveLength(1)
  })

  it('completes the release and a move on the reached case recorded at the same time', async () => {
    const later = await openOn(world.projectId, '2027-02-10')
    const gate = heldBeforeCommit(handle.db)
    const own = move(gate.db, world, later, 'note_survey', {}, '2027-03-01')
    await gate.written
    const release = move(handle.db, world, petition, 'resolve_petition', {}, '2027-03-01')
    expect(await blockedOrSettled(handle.db, release)).toBe('blocked')
    gate.commit()
    expect(await own).toMatchObject({ ok: true })
    expect(await release).toMatchObject({ ok: true })
    expect(await petitionHoldsOn(later)).toEqual([
      expect.objectContaining({ releasedOn: '2027-03-01' }),
    ])
  })

  it('completes a move on the reached case recorded while the release commits', async () => {
    const later = await openOn(world.projectId, '2027-02-10')
    const gate = heldBeforeCommit(handle.db)
    const release = move(gate.db, world, petition, 'resolve_petition', {}, '2027-03-01')
    await gate.written
    const own = move(handle.db, world, later, 'note_survey', {}, '2027-03-01')
    expect(await blockedOrSettled(handle.db, own)).toBe('blocked')
    gate.commit()
    expect(await release).toMatchObject({ ok: true })
    expect(await own).toMatchObject({ ok: true })
  })
})
