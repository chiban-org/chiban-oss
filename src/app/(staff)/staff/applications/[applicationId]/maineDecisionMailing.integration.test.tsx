import { ME_PACK } from '@packs/me'
import { ME_DIRECT_ISSUE_SWITCH } from '@packs/me/lifecycles/shared'
import { ME_STARTERS } from '@packs/me/starters'
import { and, eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, clocks, documents } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { startClocksFor } from '@/features/clocks/startClocks'
import { adoptStarter } from '@/features/config/adoptStarter'
import { getPublished } from '@/features/config/store'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import('./page')
const { recordDecisionNoticeAction } = await import('./decisionNoticeActions')

const signal = new AbortController().signal
const RECEIVED = '2027-03-01' as CivilDate
const ACTED = '2027-03-05' as CivilDate
const MAILED = '2027-03-08'
const DIRECT_TYPE = 'MBX'
const DECISION_CLOCK = 'me.bp.decision'
const NOTICE = 'Written decision notice'

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(ME_PACK)
  for (const starter of ME_STARTERS) {
    const adopted = await adoptStarter(handle.db, world.admin, starter.id, signal)
    expect(adopted.ok ? 'ok' : adopted.error, starter.id).toBe('ok')
  }
  const building = await getPublished(handle.db, 'application_type', 'BP', signal)
  const body = building?.body as ApplicationTypeBody
  await saveAndPublish(handle.db, world.admin, 'application_type', DIRECT_TYPE, {
    ...body,
    key: DIRECT_TYPE,
    prefix: DIRECT_TYPE,
    workflow: {
      ...body.workflow,
      switches: { ...body.workflow.switches, [ME_DIRECT_ISSUE_SWITCH]: true },
      allowsDirectIssue: true,
    },
  })
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filed(typeKey: string): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted', receivedDate: RECEIVED },
    at(RECEIVED),
    typeKey,
  )
  await handle.db.transaction((tx) =>
    startClocksFor(tx, made.applicationId, 'application_received', RECEIVED, signal),
  )
  return made.applicationId
}

async function move(applicationId: string, purpose: 'refuse' | 'issue'): Promise<void> {
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const moved = await handle.db.transaction((tx) =>
    moveApplication(
      tx,
      world.staff,
      {
        applicationId,
        purpose,
        coreTarget: purpose === 'refuse' ? 'denied' : 'issued',
        expectedRowVersion: row?.rowVersion ?? 0,
        effectiveOn: ACTED,
      },
      signal,
      at(ACTED),
    ),
  )
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${purpose}: ${JSON.stringify(moved)}`)
}

async function fileNotice(applicationId: string): Promise<string> {
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: applicationId,
      title: 'Notice of decision',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return doc?.id ?? ''
}

async function noticeSection(applicationId: string): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    at(MAILED),
  )
  return sectionOf(html, NOTICE) ?? ''
}

async function decisionClock(applicationId: string) {
  const [clock] = await handle.db
    .select({ status: clocks.status })
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, DECISION_CLOCK)))
  return clock?.status
}

describe.each([
  ['refused at intake', 'BP', 'refuse', 'stopped'],
  ['issued at the counter', DIRECT_TYPE, 'issue', 'met'],
] as const)('a Maine building permit %s', (_story, typeKey, purpose, clockAfter) => {
  it('offers the written decision mailing form and records it', async () => {
    const id = await filed(typeKey)
    await move(id, purpose)
    const documentId = await fileNotice(id)
    expect(await noticeSection(id)).toContain('name="documentId"')
    expect(
      await postAction(
        handle.db,
        world.staff,
        recordDecisionNoticeAction,
        { applicationId: id, documentId, mailedOn: MAILED },
        at(MAILED),
      ),
    ).toMatchObject({ ok: true })
    expect(await decisionClock(id)).toBe(clockAfter)
  })
})
