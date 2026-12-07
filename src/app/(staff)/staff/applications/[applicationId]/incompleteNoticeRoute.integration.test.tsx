import { KY_PACK } from '@packs/ky'
import { KY_STARTERS } from '@packs/ky/starters'
import { ME_PACK } from '@packs/me'
import { ME_STARTERS } from '@packs/me/starters'
import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { incompleteNotices } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { startClocksFor } from '@/features/clocks/startClocks'
import { adoptStarter } from '@/features/config/adoptStarter'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { clocksForCase } from '@/features/lifecycle/store/caseClocks'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StarterBundle, StatePack } from '@/features/packs/schema'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { sectionOf } from '@/test/htmlSections'
import { postAction, submitPanelForm } from '@/test/panelForm'
import { staffWith } from '@/test/staffUsers'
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

const signal = new AbortController().signal
const RECEIVED = '2027-03-01' as CivilDate
const VIEWED = '2027-03-04'
const NOTICE_FORM = 'Send an incomplete notice'
const GENERIC_NOTICE = 'Record: Notify of an incomplete application'

let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function filedCase(
  pack: StatePack,
  starters: StarterBundle[],
  typeKey: string,
): Promise<CaseRef> {
  setActivePackForTest(pack)
  for (const starter of starters) {
    const adopted = await adoptStarter(handle.db, world.admin, starter.id, signal)
    expect(adopted.ok ? 'ok' : adopted.error, starter.id).toBe('ok')
  }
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
  return { kind: 'application', id: made.applicationId }
}

async function pageOf(actor: Actor, applicationId: string): Promise<string> {
  let html = ''
  await postAction(
    handle.db,
    actor,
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

async function clockStatuses(ref: CaseRef) {
  return (await clocksForCase(handle.db, ref)).map((c) => [c.ruleKey, c.status])
}

const officer = {
  plumbing: () => staffWith(handle.db, ['plumbing_inspector']),
  staff: () => Promise.resolve(world.staff),
}

const STORIES = [
  {
    story: 'a Maine subsurface wastewater application',
    pack: ME_PACK,
    starters: ME_STARTERS,
    typeKey: 'SSW',
    actorOf: officer.plumbing,
  },
  {
    story: 'a Kentucky building permit',
    pack: KY_PACK,
    starters: KY_STARTERS,
    typeKey: 'BP',
    actorOf: officer.staff,
  },
]

describe.each(STORIES)('the incomplete notice on $story', ({
  pack,
  starters,
  typeKey,
  actorOf,
}) => {
  it('is offered once, by the Completeness panel, and the case moves point there', async () => {
    const ref = await filedCase(pack, starters, typeKey)
    const html = await pageOf(await actorOf(), ref.id)
    expect(html).not.toContain(GENERIC_NOTICE)
    expect(html.split(NOTICE_FORM)).toHaveLength(2)
    expect(sectionOf(html, 'Completeness')).toContain(NOTICE_FORM)
    expect(sectionOf(html, 'Case moves')).toContain('href="#completeness"')
  })

  it('is refused through the generic move form, which would skip the letter and its record', async () => {
    const ref = await filedCase(pack, starters, typeKey)
    const clocksBefore = await clockStatuses(ref)
    const sent = await submitPanelForm(
      handle.db,
      await actorOf(),
      ref,
      'notify_incomplete',
      { sent_on: VIEWED },
      at(VIEWED),
    )
    expect(sent).toMatchObject({ ok: false, error: expect.stringContaining('Completeness panel') })
    expect(await caseTransitionsFor(handle.db, ref)).toEqual([])
    expect(
      await handle.db
        .select({ id: incompleteNotices.id })
        .from(incompleteNotices)
        .where(eq(incompleteNotices.applicationId, ref.id)),
    ).toEqual([])
    expect(await clockStatuses(ref)).toEqual(clocksBefore)
  })
})
