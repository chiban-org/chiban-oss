import { ME_PACK } from '@packs/me'
import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { assessFees } from '@/features/fees/assess'
import { setActivePackForTest } from '@/features/packs/registry'
import { at } from '@/test/applicationMoveWorld'
import {
  type BoardWorld,
  recordNoRegionalImpact,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { postAction } from '@/test/panelForm'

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
const RECEIVED = '2027-03-02'
const VIEWED = '2027-03-26'
const SCHEDULER = 'value="public_hearing"'
const DECISION = 'name="motion"'

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function pageOf(world: BoardWorld, applicationId: string): Promise<string> {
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
    at(VIEWED),
  )
  return html
}

function count(html: string, needle: string): number {
  return html.split(needle).length - 1
}

async function filedVariance(inCard: boolean) {
  const world = await setupBoardWorld(handle.db, { zbaMeetings: ['2027-04-15'] })
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, RECEIVED)
  await issueListWithRecipients(handle.db, world, id, [recipient(1), recipient(2)], RECEIVED)
  await handle.db.transaction((tx) => assessFees(tx, id, 'at_notice', world.staff, signal))
  if (inCard) await recordNoRegionalImpact(handle.db, world, id)
  return { world, id }
}

async function openSitePlan(inCard: boolean) {
  setActivePackForTest(ME_PACK)
  const bindings =
    ME_PACK.manifest.classifications.find((c) => c.key === 'me.building_permit')
      ?.mandatoryRuleKeys ?? []
  const world = await setupBoardWorld(handle.db, {
    pack: ME_PACK,
    classificationKey: 'me.pb_site_plan',
    buildingType: { classification: 'me.building_permit', bindings },
  })
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, RECEIVED)
  await handle.db
    .update(applications)
    .set({
      state: 'under_review',
      stateCategory: 'open',
      substep: inCard ? 'deliberation' : 'hearing',
    })
    .where(eq(applications.id, id))
  return { world, id }
}

describe.each([
  ['hosted by Do this now', true],
  ['behind an earlier step', false],
])('one place per hearing action, %s', (_position, inCard) => {
  it('offers the public hearing of a filed New Hampshire variance once', async () => {
    const { world, id } = await filedVariance(inCard)
    const html = await pageOf(world, id)
    expect(count(html, SCHEDULER)).toBe(1)
    expect((sectionOf(html, 'Do this now') ?? '').includes(SCHEDULER)).toBe(inCard)
    expect(sectionOf(html, 'Hearings and decisions') ?? '').not.toContain(SCHEDULER)
  })

  it('offers the decision without a hearing on an open Maine site plan once', async () => {
    const { world, id } = await openSitePlan(inCard)
    const html = await pageOf(world, id)
    expect(count(html, DECISION)).toBe(1)
    expect((sectionOf(html, 'Do this now') ?? '').includes(DECISION)).toBe(inCard)
    expect(sectionOf(html, 'Hearings and decisions') ?? '').not.toContain(DECISION)
  })
})
