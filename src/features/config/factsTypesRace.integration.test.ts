import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { publishConfig } from '@/features/config/publish'
import { saveDraft } from '@/features/config/store'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { boardTypeBody } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit } from '@/test/lockWait'
import { XX_CITY_FAST_TRACK_SWITCH, XX_FACT_CHOICE_FIT } from '@/test/packs/xx/factChoiceFit'
import { XX_PROCEDURE_FACT } from '@/test/packs/xx/townFactLifecycle'

const signal = new AbortController().signal
const TYPE_KEY = 'VCT'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_FACT_CHOICE_FIT)
  expect((await publishDraft(handle.db, await procedureDraft('city'))).ok).toBe(true)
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

async function draft(kind: 'local_options' | 'application_type', key: string, body: unknown) {
  const saved = await saveDraft(handle.db, world.admin, { kind, key, body }, signal)
  if (!saved.ok) return ''
  return saved.value.versionId
}

const procedureDraft = (choice: string) =>
  draft('local_options', 'default', {
    key: 'default',
    values: {},
    facts: { [XX_PROCEDURE_FACT]: choice },
  })

const publishDraft = (db: Db, versionId: string) =>
  publishConfig(db, world.admin, versionId, signal)

async function race(first: string, second: string) {
  const gate = heldBeforeCommit(handle.db)
  const held = publishDraft(gate.db, first)
  await gate.written
  const running = publishDraft(handle.db, second)
  const waited = await blockedOrSettled(handle.db, running)
  gate.commit()
  return { waited, first: (await held).ok, second: (await running).ok }
}

describe('publishing a town choice and an application type at the same time', () => {
  it('checks the town choice against a type published while it waited', async () => {
    const type = await draft('application_type', TYPE_KEY, cityType())
    const county = await procedureDraft('county')
    expect(await race(type, county)).toEqual({ waited: 'blocked', first: true, second: false })
  })

  it('checks the type against a town choice published while it waited', async () => {
    const county = await procedureDraft('county')
    const type = await draft('application_type', TYPE_KEY, cityType())
    expect(await race(county, type)).toEqual({ waited: 'blocked', first: true, second: false })
  })
})
