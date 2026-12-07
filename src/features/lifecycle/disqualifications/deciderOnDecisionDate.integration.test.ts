import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { setActivePackForTest } from '@/features/packs/registry'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { openHookCase } from '@/test/hookWorld'
import { formsIn, routedSection } from '@/test/htmlForms'
import { at16, type LifecycleWorld, move, setupLifecycleWorld } from '@/test/lifecycleFixtures'
import {
  XX_DISQUALIFICATION,
  XX_DQ_STAFF_DECIDE,
  XX_DQ_TYPE,
  XX_DQ_TYPE_KEY,
} from '@/test/packs/xx/disqualification'
import { postAction } from '@/test/panelForm'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'
import { recordDisqualification } from './store'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  notFound: () => {
    throw new AppError(ErrorIds.DB_INVARIANT, 'NOT_FOUND')
  },
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const { default: ApplicationPage } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/page'
)

const signal = new AbortController().signal
const NOW = at16('2027-04-14')
let handle: TestDb
let world: LifecycleWorld
let ref: CaseRef
let official: Actor
let clerk: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupLifecycleWorld(handle.db, XX_DISQUALIFICATION)
  await saveAndPublish(handle.db, world.admin, 'application_type', XX_DQ_TYPE_KEY, XX_DQ_TYPE)
  ref = await openHookCase(handle.db, world, '2027-03-02', XX_DQ_TYPE_KEY)
  official = await staffActor(handle.db, 'staff')
  clerk = await staffActor(handle.db, 'staff')
  await move(handle.db, world, ref, 'take_up', {}, '2027-03-05')
  await handle.db.transaction((tx) =>
    recordDisqualification(
      tx,
      world.staff,
      {
        case: ref,
        userId: official.userId,
        ground: 'Owns an abutting lot',
        kind: 'recused',
        recordedOn: '2027-04-12' as CivilDate,
      },
      signal,
    ),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a decision made before its official was disqualified', () => {
  it('offers that official in the decider picker', async () => {
    const panel = await loadCasePanel(handle.db, ref, clerk, signal, at16('2027-04-14'))
    const decide = panel?.moves.find((m) => m.transitionKey === XX_DQ_STAFF_DECIDE)
    expect(decide?.deciders.map((d) => (d.kind === 'person' ? d.userId : null))).toContain(
      official.userId,
    )
  })

  it('records it through the form with that official as the decider', async () => {
    let html = ''
    await postAction(
      handle.db,
      clerk,
      async () => {
        const page = await ApplicationPage({ params: Promise.resolve({ applicationId: ref.id }) })
        html = renderToStaticMarkup(page as never)
        return { ok: true, message: '' }
      },
      {},
      NOW,
    )
    const forms = formsIn(routedSection(html, 'staff_decision'))
    expect(forms.map((f) => f.outcome)).toEqual(['approve', 'refuse'])
    const { csrf_token: _, ...refuse } = forms.find((f) => f.outcome === 'refuse') ?? {}
    expect(refuse).toMatchObject({ transitionKey: XX_DQ_STAFF_DECIDE, acted_on: '2027-04-14' })
    const { staffDecisionAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/caseMoveActions'
    )
    const sent = await postAction(
      handle.db,
      clerk,
      staffDecisionAction,
      { ...refuse, acted_on: '2027-04-10', decidedBy: official.userId },
      NOW,
    )
    expect(sent).toMatchObject({ ok: true })
    expect((await caseTransitionsFor(handle.db, ref)).at(-1)).toMatchObject({
      outcome: 'refuse',
      decidedBy: { kind: 'person', userId: official.userId },
      effectiveOn: '2027-04-10',
    })
  })
})
