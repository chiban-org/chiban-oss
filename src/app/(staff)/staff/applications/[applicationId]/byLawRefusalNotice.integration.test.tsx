import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { documents } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, filedPermit, setupByLawWorld } from '@/test/byLawWorld'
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
const LABEL = 'Written decision notice'
const DAY = at('2027-03-25')

let handle: TestDb
let world: ByLawWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pageOf(target: CaseRef): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    world.staff,
    async () => {
      const page = await ApplicationPage({ params: Promise.resolve({ applicationId: target.id }) })
      html = renderToStaticMarkup(page as never)
      return { ok: true, message: '' }
    },
    {},
    DAY,
  )
  return html
}

async function refusedBySilence(): Promise<{ target: CaseRef; documentId: string }> {
  const target = await filedPermit(handle.db, world, '2027-03-02')
  await runJob(handle.db, clocksDailyJob, { today: '2027-03-24' as CivilDate }, signal)
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: target.id,
      title: 'Notice of refusal letter',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return { target, documentId: doc?.id ?? '' }
}

describe('the written decision notice on a permit refused by silence', () => {
  it('reads as a refusal and offers the mailing form', async () => {
    const { target } = await refusedBySilence()
    const section = sectionOf(await pageOf(target), LABEL) ?? ''
    expect(section).toContain('Refused by operation of law on March 24, 2027')
    expect(section).not.toContain('Became final by operation of law')
    expect(section).toContain('name="documentId"')
  })

  it('records the mailing through the form and shows it beside the refusal', async () => {
    const { target, documentId } = await refusedBySilence()
    const sent = await postAction(
      handle.db,
      world.staff,
      recordDecisionNoticeAction,
      { applicationId: target.id, documentId, mailedOn: '2027-03-25' },
      DAY,
    )
    expect(sent).toMatchObject({ ok: true })
    const section = sectionOf(await pageOf(target), LABEL) ?? ''
    expect(section).toContain('Written decision notice mailed to the applicant on March 25, 2027.')
    expect(section).not.toContain('name="documentId"')
  })
})
