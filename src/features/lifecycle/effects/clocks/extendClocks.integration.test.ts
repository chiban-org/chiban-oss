import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clockAdjustments, clocks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { at16, type LifecycleWorld, move, openSiteReview } from '@/test/lifecycleFixtures'
import { applicationDocument } from '@/test/mapAmendmentSteps'
import { EXTENSION_DAYS } from '@/test/packs/xx/vocabulary/clockExtensions'
import {
  XX_EXTENSION_MULTI,
  XX_MULTI_CLOCKS,
  XX_MULTI_MOVES,
} from '@/test/packs/xx/vocabulary/clockExtensionsMulti'
import { setupExtensionWorld } from '@/test/packs/xx/vocabulary/clockExtensionsWorld'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let world: LifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupExtensionWorld(handle.db, XX_EXTENSION_MULTI)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openedOn(day: string): Promise<CaseRef> {
  const ref = await openSiteReview(handle.db, world, '2027-01-04')
  await move(handle.db, world, ref, 'take_up', {}, day)
  return ref
}

async function clockOf(ruleKey: string) {
  const [clock] = await handle.db.select().from(clocks).where(eq(clocks.ruleKey, ruleKey))
  if (clock === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no clock ${ruleKey}`)
  return clock
}

async function adjustmentsOf(ruleKey: string) {
  const clock = await clockOf(ruleKey)
  return await handle.db
    .select()
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clock.id))
}

async function record(
  ref: CaseRef,
  moveKey: string,
  on: string,
  entries: Record<string, string> = {},
) {
  return await submitPanelForm(
    handle.db,
    world.staff,
    ref,
    moveKey,
    { acted_on: on, ...entries },
    at16(on),
  )
}

const days = (n: number) => ({ [EXTENSION_DAYS]: String(n) })

async function copyOf(code: string): Promise<unknown> {
  const { vocabularyProblemCopy } = await import('@/features/lifecycle/vocabulary/index')
  return vocabularyProblemCopy(code)
}

describe('extend_clocks under a fractional cap', () => {
  it('moves both clocks in one group, then refuses a move past a quarter of the overall period', async () => {
    const ref = await openedOn('2027-02-01')
    expect(await clockOf(XX_MULTI_CLOCKS.overall)).toMatchObject({ currentDue: '2027-06-01' })
    expect(await clockOf(XX_MULTI_CLOCKS.substantive)).toMatchObject({ currentDue: '2027-04-02' })
    expect(await record(ref, XX_MULTI_MOVES.extendBoth, '2027-02-10', days(20))).toMatchObject({
      ok: true,
    })
    expect(await clockOf(XX_MULTI_CLOCKS.overall)).toMatchObject({ currentDue: '2027-06-21' })
    expect(await clockOf(XX_MULTI_CLOCKS.substantive)).toMatchObject({ currentDue: '2027-04-22' })
    const [overall] = await adjustmentsOf(XX_MULTI_CLOCKS.overall)
    const [substantive] = await adjustmentsOf(XX_MULTI_CLOCKS.substantive)
    expect(overall?.groupId).toEqual(expect.any(String))
    expect(substantive?.groupId).toBe(overall?.groupId)
    expect(await record(ref, XX_MULTI_MOVES.extendBoth, '2027-02-11', days(11))).toEqual({
      ok: false,
      error: await copyOf('extension_fraction_exceeded'),
    })
    expect(await clockOf(XX_MULTI_CLOCKS.overall)).toMatchObject({ currentDue: '2027-06-21' })
    expect(await clockOf(XX_MULTI_CLOCKS.substantive)).toMatchObject({ currentDue: '2027-04-22' })
    expect(await adjustmentsOf(XX_MULTI_CLOCKS.substantive)).toHaveLength(1)
    expect(await record(ref, XX_MULTI_MOVES.extendBoth, '2027-02-11', days(10))).toMatchObject({
      ok: true,
    })
    expect(await clockOf(XX_MULTI_CLOCKS.overall)).toMatchObject({ currentDue: '2027-07-01' })
  })
})

async function consentFieldsOf(ref: CaseRef, on: string) {
  const { loadCasePanel } = await import('@/features/lifecycle/panel/casePanelView')
  const panel = await loadCasePanel(handle.db, ref, world.staff, signal, at16(on))
  const move = panel?.moves.find((m) => m.transitionKey === XX_MULTI_MOVES.withConsent)
  return (move?.fields ?? []).filter((f) => f.key.startsWith('consent_document_'))
}

describe('consent extensions', () => {
  it('offers each consent document as a choice among the documents of the case', async () => {
    const ref = await openedOn('2027-02-01')
    const other = await openSiteReview(handle.db, world, '2027-01-05')
    const mine = await applicationDocument(handle.db, ref.id, 'Applicant consent')
    await applicationDocument(handle.db, other.id, 'Consent on another case')
    const fields = await consentFieldsOf(ref, '2027-02-10')
    expect(fields.map((f) => [f.key, f.type, f.options])).toEqual(
      ['consent_document_applicant', 'consent_document_other_local_government'].map((key) => [
        key,
        'select',
        [{ value: mine, label: 'Applicant consent' }],
      ]),
    )
  })

  it('refuses without every consent document, then stores them', async () => {
    const ref = await openedOn('2027-02-01')
    const applicant = await applicationDocument(handle.db, ref.id, 'Applicant consent')
    const county = await applicationDocument(handle.db, ref.id, 'County consent')
    const one = { ...days(10), consent_document_applicant: applicant }
    expect(await record(ref, XX_MULTI_MOVES.withConsent, '2027-02-10', one)).toEqual({
      ok: false,
      error: await copyOf('consent_missing'),
    })
    expect(await adjustmentsOf(XX_MULTI_CLOCKS.overall)).toEqual([])
    const both = { ...one, consent_document_other_local_government: county }
    expect(await record(ref, XX_MULTI_MOVES.withConsent, '2027-02-10', both)).toMatchObject({
      ok: true,
    })
    expect(await adjustmentsOf(XX_MULTI_CLOCKS.overall)).toEqual([
      expect.objectContaining({ consentDocumentIds: [applicant, county], days: 10 }),
    ])
  })

  it('refuses a consent document of another case', async () => {
    const ref = await openedOn('2027-02-01')
    const other = await openSiteReview(handle.db, world, '2027-01-05')
    const entries = {
      ...days(10),
      consent_document_applicant: await applicationDocument(handle.db, ref.id),
      consent_document_other_local_government: await applicationDocument(handle.db, other.id),
    }
    expect(await record(ref, XX_MULTI_MOVES.withConsent, '2027-02-10', entries)).toEqual({
      ok: false,
      error: await copyOf('consent_not_on_case'),
    })
  })
})

function withConsentDroppedInV2(pack: StatePack): StatePack {
  const rules = pack.manifest.rules.flatMap((r) =>
    r.key === XX_MULTI_CLOCKS.overall && r.kind === 'clock'
      ? [
          r,
          {
            ...r,
            version: 2,
            extensionKinds: (r.extensionKinds ?? []).map(({ consents: _, ...k }) => k),
          },
        ]
      : [r],
  )
  return { ...pack, manifest: { ...pack.manifest, rules } }
}

describe('consent extensions across rule versions', () => {
  it('asks for the consents of the version the running clock started under', async () => {
    const ref = await openedOn('2027-02-01')
    expect(await clockOf(XX_MULTI_CLOCKS.overall)).toMatchObject({ ruleVersion: 1 })
    setActivePackForTest(withConsentDroppedInV2(XX_EXTENSION_MULTI))
    expect(await record(ref, XX_MULTI_MOVES.withConsent, '2027-02-10', days(10))).toEqual({
      ok: false,
      error: await copyOf('consent_missing'),
    })
    expect(await adjustmentsOf(XX_MULTI_CLOCKS.overall)).toEqual([])
  })
})

describe('revival of a lapsed protection', () => {
  async function lapsed(): Promise<CaseRef> {
    const ref = await openedOn('2027-01-30')
    expect(await clockOf(XX_MULTI_CLOCKS.protection)).toMatchObject({ currentDue: '2027-03-01' })
    const lapse = await submitPanelForm(
      handle.db,
      world.staff,
      ref,
      XX_MULTI_MOVES.recordLapse,
      { lapsed_on: '2027-03-01' },
      at16('2027-03-02'),
    )
    expect(lapse).toMatchObject({ ok: true })
    expect(await clockOf(XX_MULTI_CLOCKS.protection)).toMatchObject({ status: 'lapsed' })
    return ref
  }

  it('revives within thirty days of the lapse', async () => {
    const ref = await lapsed()
    expect(await record(ref, XX_MULTI_MOVES.revive, '2027-03-20', days(365))).toMatchObject({
      ok: true,
    })
    expect(await clockOf(XX_MULTI_CLOCKS.protection)).toMatchObject({
      status: 'running',
      currentDue: '2028-02-29',
    })
  })

  it('refuses a revival dated past the window', async () => {
    const ref = await lapsed()
    expect(await record(ref, XX_MULTI_MOVES.revive, '2027-04-05', days(365))).toMatchObject({
      ok: false,
    })
    expect(await clockOf(XX_MULTI_CLOCKS.protection)).toMatchObject({
      status: 'lapsed',
      currentDue: '2027-03-01',
    })
  })
})
