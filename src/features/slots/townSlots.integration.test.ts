import { and, desc, eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applications, boards, caseTransitions } from '@/db/schema'
import { writeParcelArea } from '@/features/areas/parcelAreas'
import { parcelOfApplication } from '@/features/areas/pinArea'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import type { BoardFunction } from '@/features/packs/schema/boardTypes'
import { bindingInForce } from '@/features/slots/caseBindings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_APPEALS_AUTHORITY,
  XX_CITY,
  XX_ETJ,
  XX_EXAMINED,
  XX_EXAMINER,
  XX_EXAMINER_SLOTS,
  XX_PLAT,
  XX_PLAT_AUTHORITY,
  XX_PLAT_SLOTS,
  XX_SITE_PLAN,
  XX_SITE_PLAN_AUTHORITY,
  XX_VERMONT_SLOTS,
} from '@/test/packs/xx/slots'
import { postAction, postMoveForm, submitPanelForm } from '@/test/panelForm'
import { parseCivilDate } from '@/types/civilDate'

const DECIDE_ENTRIES = { acted_on: '2027-04-20', outcome: 'approved' }
const BYLAW = { title: 'Zoning Bylaw § 2.4', adoptedOn: '2027-01-15' }

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

let handle: TestDb
let world: AppLifecycleWorld

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function setUp(pack: StatePack, classification: string): Promise<void> {
  handle = await makeTestDb()
  stores.current = (await makeTestStore()).store
  world = await setupAppLifecycleWorld(handle.db, pack)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'SLOT',
    appTypeBody({
      key: 'SLOT',
      prefix: 'SLOT',
      classification,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

async function board(kind: string, name: string, fn: BoardFunction = 'legislative') {
  const [row] = await handle.db
    .insert(boards)
    .values({ kind, boardFunction: fn, name, shortName: name })
    .returning({ id: boards.id })
  return row?.id ?? ''
}

interface Bind {
  slot: string
  boardId: string
  area: string | null
  legalEffect: string | null
}

function bind(
  slot: string,
  boardId: string,
  extra: { area?: string; legalEffect?: string } = {},
): Bind {
  return { slot, boardId, area: extra.area ?? null, legalEffect: extra.legalEffect ?? null }
}

async function publishSlots(bindings: Bind[], on = '2027-02-01') {
  const entries: Record<string, string> = {}
  for (const b of bindings) {
    const row = `${b.slot}|${b.area ?? ''}`
    entries[`${row}|board`] = b.boardId
    entries[`${row}|effect`] = b.legalEffect ?? ''
    entries[`${row}|bylawTitle`] = BYLAW.title
    entries[`${row}|bylawAdoptedOn`] = BYLAW.adoptedOn
  }
  const { publishAuthorityAction } = await import('@/app/(staff)/staff/settings/authority/actions')
  return await postAction(handle.db, world.admin, publishAuthorityAction, entries, at(on))
}

async function fileCase(on = '2027-03-01', area: string | null = null): Promise<CaseRef> {
  stores.current = (await makeTestStore()).store
  const made = await makeApplication(handle.db, world, {}, at(on), 'SLOT')
  if (area !== null) await placeParcel(made.applicationId, area, on)
  await fileApplication(handle.db, world, made.applicationId, on)
  return { kind: 'application', id: made.applicationId }
}

async function placeParcel(applicationId: string, area: string, on: string): Promise<void> {
  const parcelId = await parcelOfApplication(handle.db, applicationId)
  const day = parseCivilDate(on)
  if (parcelId === null || !day.ok) throw new TypeError('no parcel to place')
  const written = await handle.db.transaction((tx) =>
    writeParcelArea(tx, {
      parcelId,
      areaKind: area,
      validFrom: day.value,
      setByTransitionId: null,
      recordedBy: null,
    }),
  )
  expect(written).toEqual({ ok: true, value: undefined })
}

async function underReview(on = '2027-03-01', area: string | null = null): Promise<CaseRef> {
  const target = await fileCase(on, area)
  await handle.db
    .update(applications)
    .set({ state: 'under_review', stateCategory: 'open' })
    .where(eq(applications.id, target.id))
  return target
}

async function bindingOf(target: CaseRef, slot: string, on = '2027-04-20') {
  const day = parseCivilDate(on)
  if (!day.ok) throw new TypeError(`bad date ${on}`)
  const found = await bindingInForce(handle.db, target, slot, day.value)
  if (found === null) throw new TypeError(`no binding of ${slot}`)
  return found
}

async function lastMove(target: CaseRef) {
  const [row] = await handle.db
    .select()
    .from(caseTransitions)
    .where(and(eq(caseTransitions.caseKind, target.kind), eq(caseTransitions.caseId, target.id)))
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  return row
}

async function rowVersionOf(target: CaseRef) {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, target.id))
  return row?.rowVersion ?? 0
}

async function stateOf(target: CaseRef) {
  const [row] = await handle.db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, target.id))
  return row?.state
}

async function decideBySlot(target: CaseRef, move: string, slot: string, on: string) {
  const binding = await bindingOf(target, slot, on)
  const done = await submitPanelForm(
    handle.db,
    world.staff,
    target,
    move,
    { ...DECIDE_ENTRIES, acted_on: on },
    at(on),
    { decidedBy: `slot:${binding.id}` },
  )
  expect(done).toMatchObject({ ok: true })
  return await lastMove(target)
}

describe('authority slots the town binds (24 V.S.A. § 4460)', () => {
  it('lets one DRB fill both slots and records it as the decider', async () => {
    await setUp(XX_VERMONT_SLOTS, XX_SITE_PLAN)
    const drb = await board('drb', 'Development Review Board')
    expect(
      await publishSlots([bind(XX_SITE_PLAN_AUTHORITY, drb), bind(XX_APPEALS_AUTHORITY, drb)]),
    ).toMatchObject({ ok: true })
    const sitePlan = await underReview()
    const binding = await bindingOf(sitePlan, XX_SITE_PLAN_AUTHORITY)
    expect(binding.boardId).toBe(drb)
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        sitePlan,
        'decide',
        DECIDE_ENTRIES,
        at('2027-04-20'),
        { decidedBy: `slot:${binding.id}` },
      ),
    ).toMatchObject({ ok: true })
    expect((await lastMove(sitePlan))?.decidedBy).toEqual({
      kind: 'slot',
      slot: XX_SITE_PLAN_AUTHORITY,
      bindingId: binding.id,
    })
  })

  it('refuses to publish a board the slot does not allow', async () => {
    await setUp(XX_VERMONT_SLOTS, XX_SITE_PLAN)
    const conservation = await board(
      'conservation_commission',
      'Conservation Commission',
      'advisory',
    )
    expect(await publishSlots([bind(XX_SITE_PLAN_AUTHORITY, conservation)])).toEqual({
      ok: false,
      error: 'The Conservation Commission cannot fill Site plan authority.',
    })
  })

  it('refuses to publish while a town slot has no board', async () => {
    await setUp(XX_VERMONT_SLOTS, XX_SITE_PLAN)
    const drb = await board('drb', 'Development Review Board')
    expect(await publishSlots([bind(XX_SITE_PLAN_AUTHORITY, drb)])).toEqual({
      ok: false,
      error: 'Appeals authority has no board.',
    })
  })
})

describe('a hearing examiner whose legal effect the town sets (RCW 35.63.130)', () => {
  it('binds a case received before the town published, from the date the binding took effect', async () => {
    await setUp(XX_EXAMINER_SLOTS, XX_EXAMINED)
    const examiner = await board('hearing_examiner', 'Hearing Examiner')
    await publishSlots([bind(XX_EXAMINER, examiner, { legalEffect: 'final' })])
    const early = await fileCase('2027-01-20')
    const binding = await bindingOf(early, XX_EXAMINER)
    expect([binding.boardId, binding.boundOn]).toEqual([examiner, '2027-02-01'])
  })

  it("routes the examiner's ruling by the binding's legal effect", async () => {
    await setUp(XX_EXAMINER_SLOTS, XX_EXAMINED)
    const examiner = await board('hearing_examiner', 'Hearing Examiner')
    await publishSlots([bind(XX_EXAMINER, examiner, { legalEffect: 'recommendation' })])
    const examined = await underReview()
    const binding = await bindingOf(examined, XX_EXAMINER)
    expect(
      await postMoveForm(handle.db, world.staff, {
        ref: examined,
        transitionKey: 'examiner_decision',
        rowVersion: await rowVersionOf(examined),
        values: DECIDE_ENTRIES,
        now: at('2027-04-20'),
        decidedBy: `slot:${binding.id}`,
      }),
    ).toMatchObject({ ok: false })
    await decideBySlot(examined, 'examiner_ruling', XX_EXAMINER, '2027-04-20')
    expect(await stateOf(examined)).toBe('council_review')
  })

  it("keeps an earlier move's binding after the town rebinds the slot", async () => {
    await setUp(XX_EXAMINER_SLOTS, XX_EXAMINED)
    const examiner = await board('hearing_examiner', 'Hearing Examiner')
    const other = await board('hearing_examiner', 'Second Hearing Examiner')
    await publishSlots([bind(XX_EXAMINER, examiner, { legalEffect: 'final' })])
    const examined = await underReview()
    const pinned = await bindingOf(examined, XX_EXAMINER)
    await decideBySlot(examined, 'examiner_decision', XX_EXAMINER, '2027-04-20')
    expect(
      await publishSlots([bind(XX_EXAMINER, other, { legalEffect: 'final' })], '2027-04-25'),
    ).toMatchObject({ ok: true })
    expect((await lastMove(examined))?.decidedBy).toEqual({
      kind: 'slot',
      slot: XX_EXAMINER,
      bindingId: pinned.id,
    })
    expect((await bindingOf(examined, XX_EXAMINER, '2027-04-26')).boardId).toBe(examiner)
    const later = await fileCase('2027-04-27')
    expect((await bindingOf(later, XX_EXAMINER, '2027-04-27')).boardId).toBe(other)
  })
})

describe('a plat authority bound per area (Tex. Loc. Gov’t Code § 242.001)', () => {
  it('binds the plat authority per area', async () => {
    await setUp(XX_PLAT_SLOTS, XX_PLAT)
    const planning = await board('planning_commission', 'Planning Commission')
    const joint = await board('joint_plat_office', 'Joint Plat Office')
    expect(
      await publishSlots([
        bind(XX_PLAT_AUTHORITY, planning, { area: XX_CITY }),
        bind(XX_PLAT_AUTHORITY, joint, { area: XX_ETJ }),
      ]),
    ).toMatchObject({ ok: true })
    const inEtj = await fileCase('2027-03-01', XX_ETJ)
    const inCity = await fileCase('2027-03-05', XX_CITY)
    expect((await bindingOf(inEtj, XX_PLAT_AUTHORITY)).boardId).toBe(joint)
    expect((await bindingOf(inCity, XX_PLAT_AUTHORITY)).boardId).toBe(planning)
  })
})
