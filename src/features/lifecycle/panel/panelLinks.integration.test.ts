import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it } from 'vitest'
import { appeals, applications, townCases } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { setActivePackForTest } from '@/features/packs/registry'
import { appealCaseSteps, setupAppealCaseWorld } from '@/test/appealCaseSteps'
import { setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication } from '@/test/applicationFixtures'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_APPEAL_ROUTES } from '@/test/packs/xx/appealLifecycles'
import { XX_SMOKE_REACH, XX_TOWN_SMOKE_KEY, XX_TOWN_SMOKE_PACK } from '@/test/packs/xx/townSmoke'
import type { CivilDate } from '@/types/civilDate'
import { loadCasePanel } from './casePanelView'

const signal = new AbortController().signal
let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function numberOf(applicationId: string): Promise<string> {
  const [row] = await handle.db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.number ?? ''
}

describe('the case panel names the case at the other end of each link', () => {
  it('names the permit on the appeal and the appeal route on the permit', async () => {
    handle = await makeTestDb()
    const w = await setupAppealCaseWorld(handle.db)
    const opened = await appealCaseSteps(handle.db, w).open('xx.admin_to_board', '2027-04-20')
    if (!opened.ok) throw new TypeError('the appeal did not open')
    const appeal: CaseRef = { kind: 'appeal', id: opened.value.appealId }
    const [row] = await handle.db
      .select({ applicationId: appeals.applicationId })
      .from(appeals)
      .where(eq(appeals.id, appeal.id))
    const permit: CaseRef = { kind: 'application', id: row?.applicationId ?? '' }
    const route = XX_APPEAL_ROUTES.find((r) => r.key === 'xx.admin_to_board')?.label
    const appealPanel = await loadCasePanel(
      handle.db,
      appeal,
      w.world.staff,
      signal,
      at('2027-04-21'),
    )
    const permitPanel = await loadCasePanel(
      handle.db,
      permit,
      w.world.staff,
      signal,
      at('2027-04-21'),
    )
    expect(appealPanel?.links.map((l) => l.text)).toEqual([
      `Appeal of: ${await numberOf(permit.id)}, April 20, 2027.`,
    ])
    expect(permitPanel?.links.map((l) => l.text)).toEqual([`Appeal of: ${route}, April 20, 2027.`])
  })

  it('names a town case and its reached application, and hides an application the viewer cannot see', async () => {
    handle = await makeTestDb()
    const world = await setupAppLifecycleWorld(handle.db, XX_TOWN_SMOKE_PACK)
    const id = randomUUID()
    await handle.db.insert(townCases).values({
      id,
      number: 'TC-2027-0001',
      subject: 'Shoreland map change',
      lifecycleKey: XX_TOWN_SMOKE_KEY,
      lifecycleVersion: 1,
      state: 'opened',
      stateCategory: 'intake',
      filedOn: '2027-04-01',
      createdBy: world.staff.userId,
    })
    const town: CaseRef = { kind: 'town_case', id }
    const app = await makeApplication(handle.db, world)
    const reached: CaseRef = { kind: 'application', id: app.applicationId }
    await handle.db.transaction((tx) =>
      linkCases(tx, {
        linkKind: XX_SMOKE_REACH,
        from: town,
        to: reached,
        targetTransitionId: null,
        createdOn: '2027-04-02' as CivilDate,
      }),
    )
    const now = at('2027-04-03')
    const staffLines = (await loadCasePanel(handle.db, town, world.staff, signal, now))?.links
    const reviewerLines = (await loadCasePanel(handle.db, town, world.reviewer, signal, now))?.links
    const appLines = (await loadCasePanel(handle.db, reached, world.staff, signal, now))?.links
    expect(staffLines?.map((l) => l.text)).toEqual([
      `Reached by the town case: ${app.number}, April 2, 2027.`,
    ])
    expect(reviewerLines?.map((l) => l.text)).toEqual([
      'Reached by the town case: an application, April 2, 2027.',
    ])
    expect(appLines?.map((l) => l.text)).toEqual([
      'Reached by the town case: TC-2027-0001, April 2, 2027.',
    ])
  })
})
