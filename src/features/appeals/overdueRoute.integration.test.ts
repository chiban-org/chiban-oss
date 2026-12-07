import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { caseEvents } from '@/db/schema'
import { openAppeal } from '@/features/appeals/openAppeal'
import { setActivePackForTest } from '@/features/packs/registry'
import { ROUTE_OPENED_EVENT as ROUTE_OPENED } from '@/features/packs/schema/lifecycle'
import { markOverdue } from '@/jobs/clocksDaily'
import { clockOf, errorOf, linksTo, unwrap } from '@/test/appealCaseSteps'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_BO_ACTION,
  XX_FAILURE_WINDOW,
  XX_OVERDUE_ROUTE,
  XX_OVERDUE_TYPE,
} from '@/test/packs/xx/overdueRoute'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: AppLifecycleWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, XX_OVERDUE_ROUTE)
  const classification = XX_OVERDUE_ROUTE.manifest.classifications.find(
    (c) => c.key === 'xx.building_permit',
  )
  await saveAndPublish(
    handle.db,
    world.admin,
    'application_type',
    XX_OVERDUE_TYPE,
    appTypeBody({
      key: XX_OVERDUE_TYPE,
      prefix: 'BO',
      classification: 'xx.building_permit',
      bindings: [...(classification?.mandatoryRuleKeys ?? []), XX_BO_ACTION, XX_FAILURE_WINDOW],
    }),
  )
  app = (await makeApplication(handle.db, world, {}, at('2027-04-05'), XX_OVERDUE_TYPE))
    .applicationId
  await fileApplication(handle.db, world, app, '2027-04-05')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function openOverdue(filedOn: string) {
  return await handle.db.transaction(async (tx) => {
    await markOverdue(tx, d(filedOn))
    return await openAppeal(
      tx,
      world.staff,
      {
        routeKey: 'xx.failure_to_act',
        parent: { case: { kind: 'application', id: app }, overdueClock: XX_BO_ACTION },
        filedOn: d(filedOn),
        appellantName: 'Applicant',
      },
      signal,
      at(filedOn),
    )
  })
}

describe('an appeal for failure to act', () => {
  it('refuses an appeal for failure to act while the clock is running', async () =>
    expect(errorOf(await openOverdue('2027-04-28'))).toBe('route_not_allowed'))

  it('opens one once the clock is overdue, its window from the day after the due date', async () => {
    const { appealId, nodeId } = unwrap(await openOverdue('2027-05-12'))
    expect(nodeId).toBeNull()
    expect(await linksTo(handle.db, app)).toContainEqual(
      expect.objectContaining({ fromId: appealId, targetTransitionId: null }),
    )
    expect(await clockOf(handle.db, app, XX_FAILURE_WINDOW)).toMatchObject({
      startDate: '2027-05-06',
      currentDue: '2027-06-21',
    })
  })

  it('starts its window on the route-opened event it writes on the challenged case', async () => {
    unwrap(await openOverdue('2027-05-12'))
    const events = await handle.db
      .select({ seq: caseEvents.seq, effectiveOn: caseEvents.effectiveOn })
      .from(caseEvents)
      .where(and(eq(caseEvents.caseId, app), eq(caseEvents.eventKey, ROUTE_OPENED)))
    expect(events).toEqual([expect.objectContaining({ effectiveOn: '2027-05-06' })])
    expect(await clockOf(handle.db, app, XX_FAILURE_WINDOW)).toMatchObject({
      startEvent: ROUTE_OPENED,
      startedByEventSeq: events[0]?.seq,
    })
  })
})
