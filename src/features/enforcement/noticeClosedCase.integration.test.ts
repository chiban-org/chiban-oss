import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { enforcementCases, violationNotices } from '@/db/schema'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { sendViolationNotice } from '@/features/enforcement/notices'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { caseWithFinding } from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  type EnforcementWorld,
  FIXTURE_NOW,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_PACK } from '@/test/packs/xx'

const signal = new AbortController().signal
let handle: TestDb
let store: ObjectStore
let world: EnforcementWorld

beforeEach(async () => {
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  world = await setupEnforcementWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function versionOf(caseId: string): Promise<number> {
  const [row] = await handle.db
    .select({ rowVersion: enforcementCases.rowVersion })
    .from(enforcementCases)
    .where(eq(enforcementCases.id, caseId))
  return row?.rowVersion ?? 0
}

async function moveTo(caseId: string, purpose: 'resolve' | 'close' | 'clear') {
  const moved = await moveEnforcementCase(
    handle.db,
    world.staff,
    { caseId, purpose, reason: 'Work restored.', expectedRowVersion: await versionOf(caseId) },
    signal,
    FIXTURE_NOW,
  )
  expect(moved).toMatchObject({ ok: true })
}

function send(caseId: string, findingId: string) {
  return sendViolationNotice(
    handle.db,
    store,
    world.staff,
    { caseId, findingIds: [findingId], sentOn: '2027-02-26', method: 'first_class_mail' },
    signal,
    FIXTURE_NOW,
  )
}

async function noticesOn(caseId: string): Promise<number> {
  return (
    await handle.db
      .select({ id: violationNotices.id })
      .from(violationNotices)
      .where(eq(violationNotices.caseId, caseId))
  ).length
}

describe.each([
  ['Maine', ME_PACK],
  ['Kentucky', KY_PACK],
] as [string, StatePack][])('a notice of violation in %s', (_state, pack) => {
  beforeEach(() => {
    setActivePackForTest(pack)
  })

  it('is refused on a closed case that keeps an open finding', async () => {
    const { caseId, findingId } = await caseWithFinding(handle.db, world)
    await moveTo(caseId, 'resolve')
    await moveTo(caseId, 'close')
    expect(await send(caseId, findingId)).toEqual({ ok: false, error: 'case_closed' })
    expect(await noticesOn(caseId)).toBe(0)
  })

  it('is still sent on a resolved case, as a case move', async () => {
    const { caseId, findingId } = await caseWithFinding(handle.db, world)
    await moveTo(caseId, 'resolve')
    expect(await send(caseId, findingId)).toMatchObject({ ok: true })
    expect(await noticesOn(caseId)).toBe(1)
    const moves = await caseTransitionsFor(handle.db, { kind: 'enforcement_case', id: caseId })
    expect(moves.at(-1)).toMatchObject({ transitionKey: 'send_notice', effectiveOn: '2027-02-26' })
  })
})

function withoutNoticeMove(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.caseKind !== 'enforcement_case') return lifecycle
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.filter((t) => t.purpose !== 'send_notice'),
  }
}

const XX_NO_NOTICE_MOVE: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map(withoutNoticeMove),
  },
  appealRoutes: XX_PACK.appealRoutes.filter(
    (route) => !JSON.stringify(route.from).includes('send_notice'),
  ),
}

describe('a notice of violation where the pack declares no notice move', () => {
  beforeEach(() => {
    setActivePackForTest(XX_NO_NOTICE_MOVE)
  })

  it('is refused on a closed case that keeps an open finding', async () => {
    const { caseId, findingId } = await caseWithFinding(handle.db, world)
    await moveTo(caseId, 'resolve')
    await moveTo(caseId, 'close')
    expect(await send(caseId, findingId)).toEqual({ ok: false, error: 'case_closed' })
    expect(await noticesOn(caseId)).toBe(0)
  })

  it('is still sent on a resolved case, with no case move', async () => {
    const { caseId, findingId } = await caseWithFinding(handle.db, world)
    await moveTo(caseId, 'resolve')
    expect(await send(caseId, findingId)).toMatchObject({ ok: true })
    const moves = await caseTransitionsFor(handle.db, { kind: 'enforcement_case', id: caseId })
    expect(moves.at(-1)).toMatchObject({ transitionKey: 'resolve' })
  })
})
