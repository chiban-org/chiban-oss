import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clocks } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import type { Actor } from '@/features/auth/actor'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BP_REVIEW_AFTER_COMPLETION_KEY,
  XX_BP_REVIEW_DAYS_KEY,
  XX_BP_REVIEW_KEY,
  XX_SCOPED_SETTING_RULES,
  XX_SCOPED_TYPE_KEYS,
} from '@/test/packs/xx/scopedSettingRules'
import type { CivilDate } from '@/types/civilDate'

interface MockState {
  db: unknown
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === 'chiban_csrf' ? { value: 'tok' } : undefined),
    }),
  headers: () =>
    Promise.resolve(
      new Headers({
        origin: 'https://alderpond.example',
        host: 'alderpond.example',
        'sec-fetch-site': 'same-origin',
      }),
    ),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const { publishAction } = await import('@/app/(staff)/staff/settings/actions')

const signal = new AbortController().signal
const ADOPTION = { adoptingAuthority: 'Select Board', adoptedOn: '2027-01-05' }

let handle: TestDb
let world: AppLifecycleWorld

type SettingBody = { value: number; byApplicationType?: Record<string, number> }

async function publishSettingThroughEditor(body: SettingBody, actor: Actor = world.admin) {
  state.actor = actor
  const form = new FormData()
  form.set('csrf_token', 'tok')
  form.set('kind', 'town_rule_setting')
  form.set('key', XX_BP_REVIEW_DAYS_KEY)
  form.set('body', JSON.stringify({ ruleKey: XX_BP_REVIEW_DAYS_KEY, ...ADOPTION, ...body }))
  return await publishAction(form)
}

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupAppLifecycleWorld(handle.db, XX_SCOPED_SETTING_RULES)
  const classification = XX_SCOPED_SETTING_RULES.manifest.classifications.find(
    (c) => c.key === 'xx.building_permit',
  )
  for (const key of XX_SCOPED_TYPE_KEYS) {
    await saveAndPublish(
      handle.db,
      world.admin,
      'application_type',
      key,
      appTypeBody({
        key,
        prefix: key,
        classification: 'xx.building_permit',
        bindings: [
          ...(classification?.mandatoryRuleKeys ?? []),
          XX_BP_REVIEW_KEY,
          XX_BP_REVIEW_AFTER_COMPLETION_KEY,
        ],
      }),
    )
  }
  const published = await publishSettingThroughEditor({
    value: 30,
    byApplicationType: { XB: 20, XT: 45 },
  })
  expect(published.ok).toBe(true)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function fileType(typeKey: string, day: string): Promise<string> {
  const { applicationId } = await makeApplication(handle.db, world, {}, at(day), typeKey)
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  const submitted = await submitApplication(
    handle.db,
    world.applicant,
    {
      applicationId,
      values: { classification: 'residential' },
      attestation: { statementSha256: attestationHash(app?.typeBody.attestationText ?? '') },
    },
    signal,
    at(day),
  )
  expect(submitted.ok).toBe(true)
  return applicationId
}

async function completeOn(applicationId: string, day: string): Promise<void> {
  await handle.db.transaction((tx) =>
    startClocksFor(tx, applicationId, 'application_completed', day as CivilDate, signal),
  )
}

async function dueOf(applicationId: string, ruleKey: string): Promise<string | null | undefined> {
  const [row] = await handle.db
    .select({ due: clocks.currentDue })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), eq(clocks.ruleKey, ruleKey)))
  return row?.due
}

describe('a setting scoped to the application type', () => {
  it('uses the value for the case type', async () => {
    expect(await dueOf(await fileType('XT', '2027-03-01'), XX_BP_REVIEW_KEY)).toBe('2027-04-15')
    expect(await dueOf(await fileType('XB', '2027-03-01'), XX_BP_REVIEW_KEY)).toBe('2027-03-22')
  })

  it('falls back to the base value for a type without one', async () =>
    expect(await dueOf(await fileType('XO', '2027-03-01'), XX_BP_REVIEW_KEY)).toBe('2027-03-31'))

  it('keeps the value pinned at filing after the town changes it', async () => {
    const app = await fileType('XT', '2027-03-01')
    await publishSettingThroughEditor({ value: 30, byApplicationType: { XT: 10 } })
    await completeOn(app, '2027-03-05')
    expect(await dueOf(app, XX_BP_REVIEW_AFTER_COMPLETION_KEY)).toBe('2027-04-19')
  })

  it('refuses a value for a type outside the range the pack allows', async () => {
    const refused = await publishSettingThroughEditor({
      value: 30,
      byApplicationType: { XT: 91 },
    })
    expect(refused.ok).toBe(false)
  })

  it('pins the version that was in use at filing in the case pins', async () => {
    const app = await fileType('XT', '2027-03-01')
    const context = await loadApplicationContext(handle.db, app, signal)
    expect(Object.keys(context?.pins.settings ?? {})).toEqual([XX_BP_REVIEW_DAYS_KEY])
  })
})
