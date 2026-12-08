import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes } from '@/db/schema'
import { loadAdministrativeAppeals } from '@/features/appeals/adminAppeals'
import { nodeWindow } from '@/features/appeals/nodeWindow'
import { setActivePackForTest } from '@/features/packs/registry'
import type {
  AppealRoute,
  Lifecycle,
  LifecycleTransition,
  StatePack,
} from '@/features/packs/schema'
import { type AppealCaseWorld, setupAppealCaseWorld } from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_APPEAL_CASES, XX_REHEARING_WINDOW } from '@/test/packs/xx/appealLifecycles'
import { XX_BOARD_HEARING_KEY } from '@/test/packs/xx/hearingLifecycle'

const signal = new AbortController().signal
const ADMINISTRATIVE = {
  decisionClass: ['administrative' as const],
  label: 'an administrative act',
}

let handle: TestDb
let w: AppealCaseWorld

function decidedAdministratively(l: Lifecycle): Lifecycle {
  if (l.key !== XX_BOARD_HEARING_KEY) return l
  return {
    ...l,
    transitions: l.transitions.map(
      (t): LifecycleTransition =>
        t.key === 'decide' ? { ...t, decisionClass: 'administrative' } : t,
    ),
  }
}

function listingClasses(r: AppealRoute): AppealRoute {
  if (r.key === 'xx.zba_rehearing') return { ...r, when: ADMINISTRATIVE }
  if (r.key === 'xx.admin_to_board') {
    return { ...r, when: ADMINISTRATIVE, windowRuleKey: XX_REHEARING_WINDOW }
  }
  return r
}

const CLASSED: StatePack = {
  ...XX_APPEAL_CASES,
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    lifecycles: (XX_APPEAL_CASES.manifest.lifecycles ?? []).map(decidedAdministratively),
  },
  appealRoutes: XX_APPEAL_CASES.appealRoutes.map(listingClasses),
}

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db, CLASSED)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function nodeOf(id: string) {
  const [node] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, id))
  if (node === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no node')
  return node
}

describe('appeal windows on routes that list decision classes', () => {
  it('shows the window of the route listed for the decision class on the appeal graph', async () => {
    const window = await nodeWindow(handle.db, await nodeOf(w.decisionNodeId), signal)
    expect(window?.label).toBe('Motion for rehearing')
  })

  it('shows the window of the route listed for the class in the administrative appeals view', async () => {
    await handle.db
      .update(appealNodes)
      .set({ caseTransitionId: w.decisionMoveId })
      .where(eq(appealNodes.id, w.adminNodeId))
    const lines = await loadAdministrativeAppeals(
      handle.db,
      w.world.staff,
      signal,
      at('2027-04-20'),
    )
    const admin = await nodeOf(w.adminNodeId)
    const line = lines?.find((l) => l.applicationId === admin.applicationId)
    expect(line?.statusText).toBe('Not appealed. The appeal window ends May 17, 2027.')
  })
})
