import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkPrerequisite } from '@/features/lifecycle/links/prerequisite'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_COMBINED_REVIEW,
  XX_CONDITIONAL_USE_LIFECYCLE,
  XX_ORDERING_SLOTS,
  XX_REVIEW_ORDER,
  XX_SITE_PLAN_LIFECYCLE,
} from '@/test/packs/xx/orderingSlots'
import { postAction, submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const DECIDE_ENTRIES = { outcome: 'approved' }

let handle: TestDb
let world: AppLifecycleWorld
let sitePlanReview: CaseRef
let conditionalUse: CaseRef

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
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'under_review' },
    at('2027-04-01'),
    typeKey,
  )
  return { kind: 'application', id: made.applicationId }
}

async function publishOrder(pairs: [string, string][]) {
  const entries = Object.fromEntries(
    pairs.map(([before, after]) => [
      `${XX_REVIEW_ORDER}|xx.${before}_review|xx.${after}_review`,
      'on',
    ]),
  )
  const { publishReviewOrderAction } = await import(
    '@/app/(staff)/staff/settings/review-order/actions'
  )
  return await postAction(
    handle.db,
    world.admin,
    publishReviewOrderAction,
    entries,
    at('2027-04-10'),
  )
}

function decide(target: CaseRef, on: string) {
  return submitPanelForm(
    handle.db,
    world.staff,
    target,
    'decide',
    { ...DECIDE_ENTRIES, acted_on: on },
    at(on),
  )
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_ORDERING_SLOTS)
  await publishType('SPR', XX_SITE_PLAN_LIFECYCLE)
  await publishType('CUR', XX_CONDITIONAL_USE_LIFECYCLE)
  sitePlanReview = await underReview('SPR')
  conditionalUse = await underReview('CUR')
  await handle.db.transaction((tx) =>
    linkPrerequisite(
      tx,
      {
        linkKind: XX_COMBINED_REVIEW,
        dependent: conditionalUse,
        prerequisite: sitePlanReview,
        on: '2027-04-02' as CivilDate,
      },
      signal,
    ),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a town review order between combined reviews (24 V.S.A. § 4462)', () => {
  it('holds the conditional use decision until the site plan review decides', async () => {
    expect(await publishOrder([['site_plan', 'conditional_use']])).toMatchObject({ ok: true })
    expect(await decide(conditionalUse, '2027-04-20')).toMatchObject({ ok: false })
    expect(await decide(sitePlanReview, '2027-04-21')).toMatchObject({ ok: true })
    expect(await decide(conditionalUse, '2027-04-22')).toMatchObject({ ok: true })
  })

  it('runs both in any order when the town sets none', async () =>
    expect(await decide(conditionalUse, '2027-04-20')).toMatchObject({ ok: true }))

  it('refuses to publish an order with a cycle', async () =>
    expect(
      await publishOrder([
        ['site_plan', 'conditional_use'],
        ['conditional_use', 'site_plan'],
      ]),
    ).toEqual({
      ok: false,
      error:
        'Review order Combined review has a cycle: Site plan review before Conditional use review before Site plan review.',
    }))
})
