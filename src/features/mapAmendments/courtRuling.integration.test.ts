import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes, clocks } from '@/db/schema'
import { addAppealNode } from '@/features/appeals/graph'
import { transitionApplication } from '@/features/applications/transition'
import { recordCourtRuling } from '@/features/mapAmendments/courtRuling'
import { recordLegislativeAction } from '@/features/mapAmendments/recordLegislativeAction'
import { setActivePackForTest } from '@/features/packs/registry'
import { closeAppealPeriods } from '@/jobs/appealsDaily'
import { makeTestDb, type TestDb } from '@/test/db'
import { type MapAmendmentWorld, setupMapAmendmentWorld } from '@/test/mapAmendmentFixtures'
import {
  applicationDocument,
  applicationRow,
  at,
  completedMapAmendment,
  heldCommissionHearing,
  recommend,
  transmit,
} from '@/test/mapAmendmentSteps'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: MapAmendmentWorld
let app: string

async function move(date: string) {
  const row = await applicationRow(handle.db, app)
  return await handle.db.transaction((tx) =>
    transitionApplication(
      tx,
      world.staff,
      {
        applicationId: app,
        to: 'closed',
        expectedRowVersion: row.rowVersion,
        onDate: d(date),
        closureReason: 'final_action',
      },
      signal,
      at(date),
    ),
  )
}

async function meetFollowUp() {
  await handle.db
    .update(clocks)
    .set({ status: 'met', metOn: '2027-06-01' })
    .where(and(eq(clocks.applicationId, app), eq(clocks.ruleKey, 'xx.final.probe')))
}

async function closeAppeals(date: string) {
  await handle.db.transaction((tx) => closeAppealPeriods(tx, d(date), signal))
}

async function petitioned(): Promise<string> {
  const [decision] = await handle.db
    .select({ id: appealNodes.id })
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, app), eq(appealNodes.kind, 'legislative_decision')))
  const filed = await addAppealNode(
    handle.db,
    world.staff,
    { parentId: decision?.id ?? '', kind: 'court_petition', occurredOn: d('2027-06-10') },
    signal,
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

const PENDING = {
  gateBlocked: expect.arrayContaining([
    expect.objectContaining({
      outcome: {
        status: 'blocked',
        reason: "A court petition is pending. Record the court's ruling first.",
      },
    }),
  ]),
}

beforeEach(async () => {
  setActivePackForTest(XX_MAP_AMENDMENT)
  handle = await makeTestDb()
  world = await setupMapAmendmentWorld(handle.db)
  app = await completedMapAmendment(handle.db, world)
  const { hearingId } = await heldCommissionHearing(handle.db, world, app)
  await recommend(handle.db, world, app, hearingId)
  await transmit(handle.db, world, app)
  const acted = await recordLegislativeAction(
    handle.db,
    world.staff,
    {
      applicationId: app,
      votedOn: d('2027-05-20'),
      result: 'adopted',
      path: 'adopted_recommendation',
      conditions: [],
      findings: '',
      planFinding: 'agrees_with_plan',
      votesYes: 5,
      votesNo: 2,
      bodySize: 7,
    },
    signal,
    at('2027-05-21'),
  )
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
    await closeAppeals('2027-06-22')
    const r = await move('2027-06-22')
    expect(r.ok ? null : r.error).toMatchObject(PENDING)
  })

  it('resolves the petition with the ruling and then lets the amendment close', async () => {
    const petition = await petitioned()
    await meetFollowUp()
    await closeAppeals('2027-06-22')
    const order = await applicationDocument(handle.db, app, 'Circuit Court order')
    expect((await rule(petition, { documentId: order })).ok).toBe(true)
    const [node] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, petition))
    expect(node).toMatchObject({
      status: 'resolved',
      outcome: 'affirmed',
      ruledOn: '2027-09-01',
      rulingDocumentId: order,
    })
    expect((await move('2027-09-02')).ok).toBe(true)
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
