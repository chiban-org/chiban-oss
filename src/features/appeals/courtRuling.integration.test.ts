import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes, caseLinks, clocks } from '@/db/schema'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { filePetition, firedNodeId } from '@/test/mapAmendmentFired'
import {
  type MapAmendmentWorld,
  setupMapAmendmentWorld,
  stateOf,
} from '@/test/mapAmendmentFixtures'
import { adopt, moveCase } from '@/test/mapAmendmentMoves'
import {
  applicationDocument,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  runDaily,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

const ref = () => ({ kind: 'application', id: app }) as const
const closeOn = (date: string) =>
  moveCase(
    handle.db,
    world.staff,
    { applicationId: app, transitionKey: 'close', effectiveOn: d(date), payload: {} },
    at(date),
  )

async function meetFollowUp() {
  await handle.db
    .update(clocks)
    .set({ status: 'met', metOn: '2027-06-01' })
    .where(and(clocksOfApplication(app), eq(clocks.ruleKey, 'xx.final.probe')))
}

async function petitioned(): Promise<string> {
  const filed = await filePetition(
    handle.db,
    world,
    await firedNodeId(handle.db, app),
    '2027-06-10',
    at('2027-06-10'),
  )
  if (!filed.ok) throw new Error(JSON.stringify(filed.error))
  return filed.value.nodeId
}

function rule(petitionId: string, overrides: { ruledOn?: string; documentId?: string } = {}) {
  return recordCourtRuling(
    handle.db,
    world.staff,
    {
      petitionId,
      ruledOn: d(overrides.ruledOn ?? '2027-09-01'),
      outcome: 'affirmed',
      ...(overrides.documentId === undefined ? {} : { documentId: overrides.documentId }),
    },
    signal,
    at('2027-09-02'),
  )
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const acted = await adopt(handle.db, world, app, { votedOn: '2027-05-20', now: at('2027-05-21') })
  if (!acted.ok) throw new Error(JSON.stringify(acted.error))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the court ruling on a map amendment petition', () => {
  it('keeps the amendment open while the court petition is pending', async () => {
    await petitioned()
    await meetFollowUp()
    await runDaily(handle.db, '2027-06-22')
    await handle.db.transaction((tx) => closeAppealPeriods(tx, d('2027-06-22'), signal))
    expect(
      (await blockedMoves(handle.db, ref(), world.staff, signal, at('2027-06-22'))).find(
        (m) => m.transitionKey === 'close',
      )?.reasons,
    ).toContain("A court petition is pending. Record the court's ruling first.")
    expect((await closeOn('2027-06-22')).ok).toBe(false)
  })

  it('resolves the petition with the ruling, ends its link and then lets the amendment close', async () => {
    const petition = await petitioned()
    await meetFollowUp()
    await runDaily(handle.db, '2027-06-22')
    await handle.db.transaction((tx) => closeAppealPeriods(tx, d('2027-06-22'), signal))
    const order = await applicationDocument(handle.db, app, 'Circuit Court order')
    expect((await rule(petition, { documentId: order })).ok).toBe(true)
    const [node] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, petition))
    expect(node).toMatchObject({
      status: 'resolved',
      outcome: 'affirmed',
      ruledOn: '2027-09-01',
      rulingDocumentId: order,
    })
    const [link] = await handle.db
      .select()
      .from(caseLinks)
      .where(eq(caseLinks.fromId, node?.appealId ?? ''))
    expect(link).toMatchObject({ endedOn: '2027-09-01' })
    expect((await closeOn('2027-09-02')).ok).toBe(true)
    expect(await stateOf(handle.db, app)).toMatchObject({ state: 'closed' })
  })

  it('refuses a ruling dated before the petition, a second ruling and a foreign document', async () => {
    const petition = await petitioned()
    const early = await rule(petition, { ruledOn: '2027-06-09' })
    expect(early.ok ? null : early.error).toBe('before_petition')
    const other = await completedMapAmendment(handle.db, world)
    const foreign = await applicationDocument(handle.db, other, 'Order')
    const stranger = await rule(petition, { documentId: foreign })
    expect(stranger.ok ? null : stranger.error).toBe('document_not_found')
    expect((await rule(petition)).ok).toBe(true)
    const again = await rule(petition)
    expect(again.ok ? null : again.error).toBe('already_ruled')
  })
})
