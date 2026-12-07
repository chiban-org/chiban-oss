import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BOARD_VOTE_COPY, RESOLUTION_COPY } from '@/features/appeals/appealOwnedMoves'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  nodeRow,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { makeTestDb, type TestDb } from '@/test/db'
import { findIsoDates, findUuids } from '@/test/leaks'

const state = vi.hoisted((): { db: unknown; actor: Actor | null } => ({ db: null, actor: null }))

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

const { default: AppealPage } = await import('./[appealId]/page')
const { default: CasePage } = await import('../cases/[caseKind]/[caseId]/page')
const { default: AdministrativeAppealsPage } = await import('../boards/appeals/page')

let handle: TestDb
let w: AppealCaseWorld
let steps: ReturnType<typeof appealCaseSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  state.db = handle.db
  w = await setupAppealCaseWorld(handle.db)
  steps = appealCaseSteps(handle.db, w)
  state.actor = w.world.staff
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function renderAppealPage(appealId: string): Promise<string> {
  return renderToStaticMarkup(await AppealPage({ params: Promise.resolve({ appealId }) }))
}

const escaped = (text: string) => text.replaceAll("'", '&#x27;')

function buttonsOf(html: string): string[] {
  return [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1] ?? '')
}

describe('the appeal case page', () => {
  it('shows the appeal with its state, the withdraw form and a link for each owned move', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    const html = await renderAppealPage(appealId)
    expect(html).toContain('Filed')
    expect(buttonsOf(html)).toContain('Record: Withdraw')
    expect(buttonsOf(html)).not.toContain('Record: Board vote on the motion')
    expect(html).toContain(escaped(BOARD_VOTE_COPY))
    expect(html).toContain(`href="/staff/boards/appeals/${w.app}#appeals"`)
    expect(html).toContain(`href="/staff/applications/${w.app}"`)
    const text = html.replace(/<[^>]+>/g, ' ')
    expect(findIsoDates(text)).toEqual([])
    expect(findUuids(text)).toEqual([])
  })

  it("points the resolution moves of a board appeal to the permit's Appeals panel", async () => {
    const { appealId } = unwrap(await steps.open('xx.admin_to_board', '2027-04-20'))
    const permit = (await nodeRow(handle.db, w.adminNodeId))?.applicationId ?? ''
    const html = await renderAppealPage(appealId)
    expect(html).toContain(escaped(RESOLUTION_COPY))
    expect(html).toContain(`href="/staff/applications/${permit}#appeals"`)
    expect(buttonsOf(html)).not.toContain('Record: Uphold the permit')
    expect(buttonsOf(html)).not.toContain('Record: Revoke the permit')
  })

  it('refuses someone who cannot record board decisions', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    state.actor = w.world.reviewer
    expect(await renderAppealPage(appealId)).toContain('You do not have permission')
  })
})

describe('owned appeal moves on the generic case page', () => {
  it('names where to record an owned move and offers no form for it', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    const html = renderToStaticMarkup(
      await CasePage({ params: Promise.resolve({ caseKind: 'appeal', caseId: appealId }) }),
    )
    expect(html).toContain(escaped(BOARD_VOTE_COPY))
    expect(buttonsOf(html)).not.toContain('Record: Board vote on the motion')
    expect(buttonsOf(html)).toContain('Record: Withdraw')
  })
})

describe('the administrative appeals list', () => {
  it('links an appeal case from its decision line', async () => {
    const { appealId } = unwrap(await steps.open('xx.admin_to_board', '2027-04-20'))
    const html = renderToStaticMarkup(await AdministrativeAppealsPage())
    expect(html).toContain(`href="/staff/appeals/${appealId}"`)
  })
})
