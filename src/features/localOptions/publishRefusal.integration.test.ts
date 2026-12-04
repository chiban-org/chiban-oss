import { ME_PACK } from '@packs/me'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { publishConfig } from '@/features/config/publish'
import { saveDraft } from '@/features/config/store'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'

const signal = new AbortController().signal
const REFUSAL = 'towns over 4000 residents must enforce Maine Uniform Building and Energy Code'
let handle: TestDb
let admin: Actor

beforeEach(async () => {
  setActivePackForTest(ME_PACK)
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishWith(codeChoice: string | null, residents: number) {
  const saved = await saveDraft(
    handle.db,
    admin,
    {
      kind: 'local_options',
      key: 'default',
      body: {
        key: 'default',
        values: { building_permits: true, building_code_choice: codeChoice },
        facts: { residents },
      },
    },
    signal,
  )
  if (!saved.ok) throw new Error('draft refused')
  return await publishConfig(handle.db, admin, saved.value.versionId, signal)
}

describe('publishing Maine local options', () => {
  it('refuses a code other than MUBEC above 4000 residents with the pack refusal text', async () => {
    const refused = await publishWith('me.code.mubc', 4001)
    expect(refused).toEqual({
      ok: false,
      error: { invalid: [{ path: 'values.building_code_choice', message: REFUSAL }] },
    })
  })

  it('refuses no code above 4000 residents', async () => {
    const refused = await publishWith(null, 4001)
    expect(refused).toEqual({
      ok: false,
      error: { invalid: [{ path: 'values.building_code_choice', message: REFUSAL }] },
    })
  })

  it('publishes MUBEC above 4000 residents and any code at 4000', async () => {
    expect((await publishWith('me.code.mubec', 4001)).ok).toBe(true)
    expect((await publishWith('me.code.mubc', 4000)).ok).toBe(true)
  })
})
