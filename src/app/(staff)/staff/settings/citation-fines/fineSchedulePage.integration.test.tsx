import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishLocalOptions } from '@/test/localOptionFixtures'
import { XX_CITATION, XX_CITATION_OPTIONS_ON } from '@/test/packs/xx/citation'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

interface MockState {
  db: unknown
  actor: Actor | null
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))

const { default: CitationFinesPage } = await import('./page')

const signal = new AbortController().signal
let handle: TestDb
let admin: Actor

beforeAll(async () => {
  setActivePackForTest(XX_CITATION)
  handle = await makeTestDb()
  state.db = handle.db
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  state.actor = admin
  await publishLocalOptions(handle.db, admin, { 'xx.code_board': true })
  const added = await addFineEntry(
    handle.db,
    admin,
    {
      offerKey: 'zoning',
      ordinanceSection: 'Vellmora Zoning Code 7.2',
      label: 'Parking in a front yard',
      fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 25000 },
      effectiveFrom: '2027-01-01' as CivilDate,
      civilOffenseConfirmed: true,
    },
    signal,
  )
  if (!added.ok) throw new Error(added.error)
})
afterAll(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('citation fine schedule page', () => {
  it('lists an entry with both fines and says its group is not offered yet', async () => {
    const html = renderToStaticMarkup(await CitationFinesPage())
    expect(html).toContain(
      'Vellmora Zoning Code 7.2, Parking in a front yard: $50.00 if not contested, up to $250.00 if contested. Effective January 1, 2027.',
    )
    expect(html).toContain(
      'Not offered until the town turns on the options for this group in <a class="underline" href="/staff/settings/local_options">Local options</a>.',
    )
    expect(html).toContain(
      'The town has confirmed that this ordinance section says each violation is a civil offense (<a href="https://laws.example/vellmora/code-board-act" class="underline">Vellmora Code Board Act 2</a>).',
    )
  })

  it('names the options page by the pack settings title', async () => {
    setActivePackForTest({
      ...XX_CITATION,
      labels: {
        ...XX_CITATION.labels,
        localOptions: { ...XX_CITATION.labels.localOptions, title: 'Vellmora town choices' },
      },
    })
    const html = renderToStaticMarkup(await CitationFinesPage())
    setActivePackForTest(XX_CITATION)
    expect(html).toContain(
      'in <a class="underline" href="/staff/settings/local_options">Vellmora town choices</a>.',
    )
  })

  it('drops the closed-group line once the options are on', async () => {
    await publishLocalOptions(handle.db, admin, XX_CITATION_OPTIONS_ON)
    const html = renderToStaticMarkup(await CitationFinesPage())
    expect(html).not.toContain('Not offered until the town turns on the options')
  })
})
