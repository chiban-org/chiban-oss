import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { selectmenCertifications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import { type ByLawWorld, certificationCase, setupByLawWorld } from '@/test/byLawWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { postAction, submitPanelForm } from '@/test/panelForm'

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

const signal = new AbortController().signal
const NOW = at('2027-05-26')

let handle: TestDb
let world: ByLawWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupByLawWorld(handle.db)
})

afterAll(async () => {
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
    NOW,
  )
  return html
}

describe('a certification request on the case panel', () => {
  it('points the panel at the board panel that holds the certification form', async () => {
    const target = await certificationCase(handle.db, world, '2027-05-19')
    const panel = await loadCasePanel(handle.db, target, world.staff, signal, NOW)
    expect(panel?.moves.find((m) => m.transitionKey === 'request_certification')?.form).toBe(
      'certification',
    )
    const html = await pageOf(target)
    expect(html.split('data-form="certification"')[1]?.split('</div>')[0]).toContain(
      'href="#board"',
    )
    expect(sectionOf(html, 'Decision follow-up')).toContain('name="decidedOn"')
  })

  it('refuses the generic form and records no request', async () => {
    const target = await certificationCase(handle.db, world, '2027-05-19')
    const sent = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'request_certification',
      {
        requested_on: '2027-05-20',
        requested_by: 'legislative_body',
        requester_name: 'Governing body',
        status: 'certified',
      },
      NOW,
    )
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('board panel') })
    expect(await caseTransitionsFor(handle.db, target)).toEqual([])
  })

  it('records it through the certification action with its decision date', async () => {
    const target = await certificationCase(handle.db, world, '2027-05-19')
    const { certificationAction } = await import('@/app/(staff)/staff/boards/actions')
    const sent = await postAction(
      handle.db,
      world.staff,
      certificationAction,
      {
        applicationId: target.id,
        requestedOn: '2027-05-20',
        outcome: 'certified',
        decidedOn: '2027-05-25',
      },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, target)).map((t) => t.transitionKey)).toEqual([
      'request_certification',
      'deemed_approval',
    ])
    const rows = await handle.db
      .select({ decidedOn: selectmenCertifications.decidedOn })
      .from(selectmenCertifications)
      .where(eq(selectmenCertifications.applicationId, target.id))
    expect(rows).toEqual([{ decidedOn: '2027-05-25' }])
  })
})
