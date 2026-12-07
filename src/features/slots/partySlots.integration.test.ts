import { and, desc, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, caseTransitions, users } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { bindingById, bindingHistory, bindingInForce } from '@/features/slots/caseBindings'
import type { ObjectStore } from '@/features/storage/objectStore'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import {
  XX_PARTY_SLOTS,
  XX_PRIVATE_REVIEW,
  XX_PROVIDER_PERMIT,
  XX_RELIEF_CLAIM,
} from '@/test/packs/xx/partySlots'
import { submitPanelForm } from '@/test/panelForm'
import { parseCivilDate } from '@/types/civilDate'

const stores = vi.hoisted((): { current: ObjectStore | null } => ({ current: null }))

vi.mock('@/features/storage/objectStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/storage/objectStore')>()),
  getObjectStore: () => stores.current,
}))

const signal = new AbortController().signal
const REVIEW_ENTRIES = { acted_on: '2027-03-10' }
const HELD = 'Private plan review is held by R. Reviewer; the town may not act on it.'

let handle: TestDb
let world: AppLifecycleWorld
let clerk: Actor
let official: Actor
let permit: CaseRef
let claim: CaseRef

async function publishType(key: string, classification: string): Promise<void> {
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    key,
    appTypeBody({
      key,
      prefix: key,
      classification,
      bindings: [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

async function underReview(typeKey: string): Promise<CaseRef> {
  stores.current = (await makeTestStore()).store
  const made = await makeApplication(handle.db, world, {}, at('2027-03-01'), typeKey)
  await fileApplication(handle.db, world, made.applicationId, '2027-03-01')
  await handle.db
    .update(applications)
    .set({ state: 'under_review', stateCategory: 'open' })
    .where(eq(applications.id, made.applicationId))
  return { kind: 'application', id: made.applicationId }
}

function provider(
  name: string,
  opts: { on: string; licensedThrough?: string; email?: string },
): Record<string, string> {
  return {
    bound_on: opts.on,
    party_name: name,
    party_license: 'PR-1001',
    licensed_through: opts.licensedThrough ?? '2028-01-01',
    party_email: opts.email ?? 'provider@reviewers.example',
  }
}

async function record(
  actor: Actor,
  target: CaseRef,
  move: string,
  entries: Record<string, string>,
  on: string,
  decidedBy?: string,
) {
  return await submitPanelForm(
    handle.db,
    actor,
    target,
    move,
    entries,
    at(on),
    decidedBy === undefined ? {} : { decidedBy },
  )
}

async function slotDecider(target: CaseRef, slot: string, on: string): Promise<string> {
  const day = parseCivilDate(on)
  if (!day.ok) throw new TypeError(`bad date ${on}`)
  const binding = await bindingInForce(handle.db, target, slot, day.value)
  if (binding === null) throw new TypeError(`no binding of ${slot}`)
  return `slot:${binding.id}`
}

async function blockedReasons(target: CaseRef, move: string, viewer: Actor, on: string) {
  const blocked = await blockedMoves(handle.db, target, viewer, signal, at(on))
  return blocked.find((b) => b.transitionKey === move)?.reasons ?? []
}

async function partyOfMove(target: CaseRef, move: string): Promise<string | null> {
  const [row] = await handle.db
    .select({ decidedBy: caseTransitions.decidedBy })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, target.kind),
        eq(caseTransitions.caseId, target.id),
        eq(caseTransitions.transitionKey, move),
      ),
    )
    .orderBy(desc(caseTransitions.seq))
    .limit(1)
  const decider = row?.decidedBy as { kind: string; bindingId?: string } | undefined
  if (decider?.bindingId === undefined) return null
  return (await bindingById(handle.db, decider.bindingId))?.party?.name ?? null
}

async function applicantEmail(): Promise<string> {
  const [row] = await handle.db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, world.applicant.userId))
  return row?.email ?? ''
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_PARTY_SLOTS)
  clerk = world.staff
  official = world.admin
  await publishType('PRV', XX_PROVIDER_PERMIT)
  await publishType('CLM', XX_RELIEF_CLAIM)
  permit = await underReview('PRV')
  claim = await underReview('CLM')
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a private provider the owner elects (Fla. Stat. § 553.791)', () => {
  it('blocks the official from plan review once the owner elects a private provider', async () => {
    expect(
      await record(official, permit, 'plan_review', { acted_on: '2027-03-04' }, '2027-03-04'),
    ).toMatchObject({
      ok: true,
    })
    await record(
      clerk,
      permit,
      'elect_provider',
      provider('R. Reviewer', { on: '2027-03-05' }),
      '2027-03-05',
    )
    const refused = await record(official, permit, 'plan_review', REVIEW_ENTRIES, '2027-03-10')
    expect(refused).toEqual({ ok: false, error: 'You do not have permission to do this.' })
    expect(await blockedReasons(permit, 'plan_review', official, '2027-03-10')).toEqual([HELD])
    const decider = await slotDecider(permit, XX_PRIVATE_REVIEW, '2027-03-10')
    expect(
      await record(clerk, permit, 'plan_review', REVIEW_ENTRIES, '2027-03-10', decider),
    ).toMatchObject({ ok: true })
  })

  it('names the party holding the slot to the official', async () => {
    await record(
      clerk,
      permit,
      'elect_provider',
      provider('R. Reviewer', { on: '2027-03-05' }),
      '2027-03-05',
    )
    expect(await blockedReasons(permit, 'plan_review', official, '2027-03-10')).toEqual([HELD])
  })

  it('keeps the rebind history and the earlier decider', async () => {
    await record(
      clerk,
      permit,
      'elect_provider',
      provider('R. Reviewer', { on: '2027-03-05' }),
      '2027-03-05',
    )
    const first = await slotDecider(permit, XX_PRIVATE_REVIEW, '2027-03-10')
    await record(clerk, permit, 'plan_review', REVIEW_ENTRIES, '2027-03-10', first)
    await record(
      clerk,
      permit,
      'replace_provider',
      provider('S. Second', { on: '2027-03-20' }),
      '2027-03-20',
    )
    const history = await bindingHistory(handle.db, permit, XX_PRIVATE_REVIEW)
    expect(history.map((b) => [b.party?.name, b.endedOn])).toEqual([
      ['R. Reviewer', '2027-03-20'],
      ['S. Second', null],
    ])
    expect(await partyOfMove(permit, 'plan_review')).toBe('R. Reviewer')
  })

  it('refuses a reviewer whose license lapsed', async () => {
    await record(
      clerk,
      permit,
      'elect_provider',
      provider('R. Reviewer', { licensedThrough: '2027-03-08', on: '2027-03-05' }),
      '2027-03-05',
    )
    expect(await blockedReasons(permit, 'plan_review', clerk, '2027-03-10')).toEqual([
      "R. Reviewer's license lapsed on March 8, 2027.",
    ])
    const decider = await slotDecider(permit, XX_PRIVATE_REVIEW, '2027-03-10')
    expect(
      await record(clerk, permit, 'plan_review', REVIEW_ENTRIES, '2027-03-10', decider),
    ).toMatchObject({ ok: false })
  })

  it('refuses a reviewer who is a party to the application', async () => {
    const email = await applicantEmail()
    await record(
      clerk,
      permit,
      'elect_provider',
      provider('A. Applicant', { email, on: '2027-03-05' }),
      '2027-03-05',
    )
    expect(await blockedReasons(permit, 'plan_review', clerk, '2027-03-10')).toEqual([
      'A. Applicant is a party to this application.',
    ])
  })
})

describe('a special magistrate both sides agree to (Fla. Stat. § 70.51)', () => {
  it('binds a special magistrate only with both consents', async () => {
    const magistrate = { bound_on: '2027-03-05', party_name: 'M. Magistrate' }
    expect(
      await record(
        clerk,
        claim,
        'choose_magistrate',
        { ...magistrate, consents: 'applicant' },
        '2027-03-05',
      ),
    ).toMatchObject({ ok: false })
    expect(
      await record(
        clerk,
        claim,
        'choose_magistrate',
        { ...magistrate, consents: 'applicant,town' },
        '2027-03-05',
      ),
    ).toMatchObject({ ok: true })
  })
})
