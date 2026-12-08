import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applications, clocks, documents } from '@/db/schema'
import { recordDecisionNotice } from '@/features/applications/decisionNotice'
import { STAFF_DECISION_LETTER_TITLE } from '@/features/applications/staffDecision'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import { sweepLifecycleOutcomes } from '@/features/lifecycle/runner/sweep'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { moveByTarget } from '@/test/moveByTarget'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPERATION_OF_LAW_LIFECYCLES } from '@/test/packs/xx/operationOfLawLifecycles'
import { signedOffReview } from '@/test/reviewFixtures'
import { addDays, type CivilDate } from '@/types/civilDate'

const state = vi.hoisted((): { db: unknown; actor: unknown } => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/headers', () => ({
  cookies: () => Promise.resolve({ get: () => undefined }),
  headers: () => Promise.resolve(new Headers()),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new Error('NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)

const signal = new AbortController().signal
const RULE = 'xx.bp.decision'
const STARTED = '2099-03-01' as CivilDate
const ROLLED_DUE = addDays(STARTED, 22)
const LABEL = 'Written decision notice'

const refusingPack = XX_OPERATION_OF_LAW_LIFECYCLES

let handle: TestDb
let world: PermitWorld
let applicationId: string

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(refusingPack)
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    'BPX',
    appTypeBody({
      key: 'BPX',
      prefix: 'BX',
      classification: 'xx.building_permit',
      bindings: [RULE],
    }),
  )
  const app = await makeApplication(handle.db, world, { state: 'under_review' }, new Date(), 'BPX')
  applicationId = app.applicationId
  await handle.db.transaction((tx) =>
    startClocksFor(tx, applicationId, 'application_completed', STARTED, signal),
  )
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function page(): Promise<string> {
  state.actor = world.staff
  return renderToStaticMarkup(
    (await ApplicationPage({ params: Promise.resolve({ applicationId }) })) as never,
  )
}

async function addDocument(
  title: string,
  docKind: (typeof documents.$inferInsert)['docKind'] = 'attachment',
): Promise<string> {
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title,
      docKind,
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

async function decide(): Promise<void> {
  await signedOffReview(handle.db, world, applicationId, signal)
  const [row] = await handle.db
    .select()
    .from(applications)
    .where(eq(applications.id, applicationId))
  const moved = await handle.db.transaction((tx) =>
    moveByTarget(
      tx,
      world.staff,
      { applicationId, to: 'decided', expectedRowVersion: row?.rowVersion ?? 0 },
      signal,
    ),
  )
  expect(moved.ok).toBe(true)
}

describe('the written decision notice section', () => {
  it('shows the due date and citation without a form before the decision', async () => {
    await addDocument('Notice of decision letter')
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(`${LABEL} due March 23, 2099 (Vellmora Permit Act 4).`)
    expect(section).not.toContain('name="documentId"')
  })

  it('shows the due date and citation, and a form listing the documents and a mailed date', async () => {
    await addDocument('Notice of decision letter')
    await decide()
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(`${LABEL} due March 23, 2099 (Vellmora Permit Act 4).`)
    expect(section).toContain('Notice of decision letter')
    expect(section).toContain('name="documentId"')
    expect(section).toContain('name="mailedOn"')
    expect(section).toContain('type="date"')
    expect(section).toContain('Record the written decision notice')
  })

  it('lists the generated decision letter first and preselects it', async () => {
    await addDocument('Notice of decision letter')
    const letterId = await addDocument(STAFF_DECISION_LETTER_TITLE)
    await decide()
    const section = sectionOf(await page(), LABEL) ?? ''
    const letterAt = section.indexOf(STAFF_DECISION_LETTER_TITLE)
    expect(letterAt).toBeGreaterThan(-1)
    expect(letterAt).toBeLessThan(section.indexOf('Notice of decision letter'))
    expect(section).toContain(`value="${letterId}" selected=""`)
  })

  it('shows the mailed date once the notice is recorded and drops the form', async () => {
    const documentId = await addDocument('Notice of decision letter')
    await decide()
    const recorded = await recordDecisionNotice(
      handle.db,
      world.staff,
      { applicationId, documentId, mailedOn: '2026-03-15' as CivilDate },
      signal,
    )
    expect(recorded.ok).toBe(true)
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(`${LABEL} mailed on March 15, 2026.`)
    expect(section).not.toContain('name="documentId"')
  })

  it('says the notice is not recorded once the day has passed on a decided application', async () => {
    await decide()
    await handle.db
      .update(clocks)
      .set({ currentDue: '2020-01-10' })
      .where(clocksOfApplication(applicationId))
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(`${LABEL} was due January 10, 2020 and is not recorded.`)
    expect(section).not.toContain('(Vellmora Permit Act 4)')
  })

  it('shows the refusal by operation of law after the sweep', async () => {
    await handle.db.transaction((tx) => sweepLifecycleOutcomes(tx, addDays(ROLLED_DUE, 1), signal))
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(
      'Refused by operation of law on March 24, 2099 (Vellmora Permit Act 4).',
    )
    expect(section).not.toContain('name="documentId"')
  })

  it('keeps the form open after a refusal and shows a notice mailed afterwards', async () => {
    await handle.db.transaction((tx) => sweepLifecycleOutcomes(tx, addDays(ROLLED_DUE, 1), signal))
    const documentId = await addDocument('Notice of decision letter')
    const open = sectionOf(await page(), LABEL)
    expect(open).toContain('name="documentId"')
    const recorded = await recordDecisionNotice(
      handle.db,
      world.staff,
      { applicationId, documentId, mailedOn: '2026-03-15' as CivilDate },
      signal,
    )
    expect(recorded.ok).toBe(true)
    const section = sectionOf(await page(), LABEL)
    expect(section).toContain(
      'Refused by operation of law on March 24, 2099 (Vellmora Permit Act 4). Written decision notice mailed to the applicant on March 15, 2026.',
    )
    expect(section).not.toContain('name="documentId"')
  })

  it('does not appear under a pack with no refusal consequence', async () => {
    setActivePackForTest(XX_PACK)
    const plain = await makeApplication(
      handle.db,
      world,
      { state: 'under_review' },
      new Date(),
      'BPX',
    )
    applicationId = plain.applicationId
    await handle.db.transaction((tx) =>
      startClocksFor(tx, applicationId, 'application_completed', STARTED, signal),
    )
    expect(sectionOf(await page(), LABEL)).toBeNull()
  })
})
