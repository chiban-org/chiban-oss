import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_DIRECT_ISSUE_SWITCH } from '@/test/packs/xx/permitLifecycle'
import {
  XX_SWITCHED_CLOCK,
  XX_SWITCHED_MOVE,
  XX_TYPE_SWITCH_FACTS,
} from '@/test/packs/xx/typeSwitchFacts'
import { submitPanelForm } from '@/test/panelForm'

const SWITCHED_ON = 'XC'

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_TYPE_SWITCH_FACTS)
  const mandatory =
    XX_TYPE_SWITCH_FACTS.manifest.classifications.find((c) => c.key === 'xx.building_permit')
      ?.mandatoryRuleKeys ?? []
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    SWITCHED_ON,
    appTypeBody({
      key: SWITCHED_ON,
      prefix: SWITCHED_ON,
      classification: 'xx.building_permit',
      bindings: [...mandatory, XX_SWITCHED_CLOCK],
      workflow: {
        allowsDirectIssue: false,
        substeps: [],
        closesOn: 'certificate_of_occupancy',
        switches: { [XX_DIRECT_ISSUE_SWITCH]: true },
      },
    }),
  )
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function submitted(): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'submitted' },
    at('2027-05-03'),
    SWITCHED_ON,
  )
  return made.applicationId
}

describe('a switch the case type turns on', () => {
  it('meets a move condition on that switch, recorded through the form', async () => {
    const id = await submitted()
    const done = await submitPanelForm(
      handle.db,
      world.staff,
      { kind: 'application', id },
      XX_SWITCHED_MOVE,
      { acted_on: '2027-05-03' },
      at('2027-05-03'),
    )
    expect(done).toMatchObject({ ok: true })
  })

  it('starts a clock whose condition reads that switch', async () => {
    const { applicationId: id } = await makeApplication(
      handle.db,
      world,
      { state: 'decided' },
      at('2027-05-03'),
      SWITCHED_ON,
    )
    const issued = await applicationMover(handle.db, world).move(id, world.staff, {
      purpose: 'issue',
      coreTarget: 'issued',
    })
    expect(issued).toMatchObject({ ok: true })
    const started = await handle.db
      .select({ status: clocks.status })
      .from(clocks)
      .where(and(eq(clocks.applicationId, id), eq(clocks.ruleKey, XX_SWITCHED_CLOCK)))
    expect(started).toEqual([{ status: 'running' }])
  })
})
