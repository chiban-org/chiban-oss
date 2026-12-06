import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { boardTypeBody } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_CITY_FAST_TRACK_SWITCH, XX_FACT_CHOICE_FIT } from '@/test/packs/xx/factChoiceFit'
import { XX_PROCEDURE_FACT } from '@/test/packs/xx/townFactLifecycle'
import { postAction } from '@/test/panelForm'

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new AppError(ErrorIds.DB_INVARIANT, `NEXT_REDIRECT:${url}`)
  },
}))

const actions = await import('@/app/(staff)/staff/settings/actions')
const { previewWorkflowAction } = await import('@/app/(staff)/staff/settings/previewActions')

const NOW = new Date('2027-03-01T15:00:00Z')
const TYPE_KEY = 'VCT'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_FACT_CHOICE_FIT)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

function cityType() {
  const base = boardTypeBody('xx.board_variance', TYPE_KEY, TYPE_KEY, {}, XX_FACT_CHOICE_FIT)
  return {
    ...base,
    workflow: { ...base.workflow, switches: { [XX_CITY_FAST_TRACK_SWITCH]: true } },
  }
}

async function publish(kind: string, key: string, body: unknown) {
  return await postAction(
    handle.db,
    world.admin,
    actions.publishAction,
    { kind, key, body: JSON.stringify(body) },
    NOW,
  )
}

const procedure = (choice: string) =>
  publish('local_options', 'default', {
    key: 'default',
    values: {},
    facts: { [XX_PROCEDURE_FACT]: choice },
  })

describe('a town fact that chooses the lifecycle', () => {
  it('refuses a choice that would leave a published type unable to take applications', async () => {
    expect((await procedure('city')).ok).toBe(true)
    expect((await publish('application_type', TYPE_KEY, cityType())).ok).toBe(true)
    expect((await procedure('county')).ok).toBe(false)
  })

  it('previews the workflow against the lifecycle filing would choose', async () => {
    expect((await procedure('city')).ok).toBe(true)
    const shown = await postAction(
      handle.db,
      world.admin,
      previewWorkflowAction,
      { key: TYPE_KEY, body: JSON.stringify(cityType()), previewReceived: '2027-03-01' },
      NOW,
    )
    expect(shown).toMatchObject({ ok: true, preview: { issues: [] } })
  })
})
