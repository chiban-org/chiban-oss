import { KY_PACK } from '@packs/ky'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { assessFees } from '@/features/fees/assess'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { at } from '@/test/applicationMoveWorld'
import { type BoardWorld, setupBoardWorld, submitBoardApplication } from '@/test/boardFixtures'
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

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function buildingType(pack: StatePack, classification: string) {
  const bindings =
    pack.manifest.classifications.find((c) => c.key === classification)?.mandatoryRuleKeys ?? []
  return { classification, bindings }
}

async function filedCase(pack: StatePack, classificationKey: string, building: string) {
  setActivePackForTest(pack)
  const world: BoardWorld = await setupBoardWorld(handle.db, {
    pack,
    classificationKey,
    buildingType: buildingType(pack, building),
  })
  const id = await submitBoardApplication(handle.db, world, world.zbaTypeKey, RECEIVED)
  await issueListWithRecipients(handle.db, world, id, [recipient(1), recipient(2)], RECEIVED)
  await handle.db.transaction((tx) => assessFees(tx, id, 'at_notice', world.staff, signal))
  return { world, id }
}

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

describe.each([
  ['a New Hampshire variance', NH_PACK, 'nh.zba_variance', 'nh.building_permit'],
  ['a Maine board of appeals variance', ME_PACK, 'me.boa_variance', 'me.building_permit'],
  ['a Kentucky conditional use', KY_PACK, 'ky.boa_conditional_use', 'ky.bp_single_family'],
] as const)('%s filed and awaiting its hearing', (_story, pack, classificationKey, building) => {
  it('shows the board panel with its abutter list and notice cost controls', async () => {
    const { world, id } = await filedCase(pack, classificationKey, building)
    const [row] = await handle.db
      .select({ category: applications.stateCategory })
      .from(applications)
      .where(eq(applications.id, id))
    expect(row?.category).toBe('intake')
    const html = await pageOf(world, id)
    expect(sectionOf(html, 'Abutter lists')).toContain('Draw a new list')
    expect(sectionOf(html, 'Notice costs')).toContain(
      'End this application for unpaid notice costs',
    )
  })

  it('offers no acceptance vote the board panel cannot record', async () => {
    const { world, id } = await filedCase(pack, classificationKey, building)
    const html = await pageOf(world, id)
    expect(sectionOf(html, 'Board')).not.toContain('name="outcome"')
    expect(sectionOf(html, 'Case moves')).not.toContain('Record the completeness vote')
  })
})
