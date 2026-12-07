import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, caseLinks, documents } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { recordRelianceResolution } from '@/features/boards/exercise'
import { recordDecisionRecording, recordFinalWrittenApproval } from '@/features/decisions/recording'
import { varianceGateDefinitions } from '@/features/decisions/recordingGate'
import { evaluateGates } from '@/features/gates/evaluateGates'
import { registerGate } from '@/features/gates/registry'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { BOARD_FIXTURE_NOW, type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { addAgentParty } from '@/test/deliveryFixtures'
import {
  BOA_ADMIN_TYPE,
  BOA_MEETINGS,
  decidedBoa,
  ME_PERMIT_TYPE,
  publishBoardOfAppealsTypes,
} from '@/test/maineBoardOfAppealsFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const GATE = 'me.boa.variance_recorded'
const RELIANCE = 'me.relies_on_variance'
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { zbaMeetings: BOA_MEETINGS })
  setActivePackForTest(ME_PACK)
  for (const gate of varianceGateDefinitions()) registerGate(gate)
  await publishBoardOfAppealsTypes(handle.db, world)
  await addAgentParty(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function approvedVariance() {
  const made = await decidedBoa(handle.db, world)
  const approved = await recordFinalWrittenApproval(
    handle.db,
    world.staff,
    { decisionId: made.decisionId, approvedOn: d('2027-04-20') },
    signal,
    BOARD_FIXTURE_NOW,
  )
  expect(approved.ok).toBe(true)
  return made
}

async function permit(): Promise<string> {
  const made = await makeApplication(
    handle.db,
    world,
    { state: 'decided' },
    BOARD_FIXTURE_NOW,
    ME_PERMIT_TYPE,
  )
  return made.applicationId
}

async function relyOn(permitId: string, varianceId: string) {
  const { linkRelianceAction } = await import(
    '@/app/(staff)/staff/applications/[applicationId]/relianceActions'
  )
  return await postAction(
    handle.db,
    world.staff,
    linkRelianceAction,
    { applicationId: permitId, varianceApplicationId: varianceId },
    BOARD_FIXTURE_NOW,
  )
}

async function gateOf(applicationId: string) {
  const app = await loadApplicationContext(handle.db, applicationId, signal)
  if (app === null) throw new TypeError('missing application')
  const results = await handle.db.transaction((tx) =>
    evaluateGates(tx, app, 'active', d('2027-06-01'), signal),
  )
  return results.find((g) => g.key === GATE)?.outcome
}

async function numberOf(applicationId: string) {
  const [row] = await handle.db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.number ?? ''
}

async function recordCertificate(made: { applicationId: string; decisionId: string }) {
  const [doc] = await handle.db
    .insert(documents)
    .values({
      recordKind: 'application',
      recordId: made.applicationId,
      title: 'Variance certificate',
      docKind: 'attachment',
      createdByKind: 'system',
    })
    .returning({ id: documents.id })
  return await recordDecisionRecording(
    handle.db,
    world.staff,
    {
      decisionId: made.decisionId,
      registry: 'Fernhollow County Registry of Deeds',
      book: '5120',
      page: '77',
      recordedOn: d('2027-05-10'),
      certificateDocumentId: doc?.id ?? '',
    },
    signal,
    BOARD_FIXTURE_NOW,
  )
}

describe('a Maine permit relying on a variance', () => {
  it('passes the gate as not applicable with no relied variance', async () => {
    expect(await gateOf(await permit())).toBeUndefined()
  })

  it('blocks while the relied variance is approved and unrecorded, naming it', async () => {
    const variance = await approvedVariance()
    const permitId = await permit()
    expect(await relyOn(permitId, variance.applicationId)).toMatchObject({ ok: true })
    expect(await gateOf(permitId)).toEqual({
      status: 'blocked',
      reason: `Relies on ${await numberOf(variance.applicationId)}, which is not valid until its certificate is recorded.`,
    })
  })

  it('passes once the certificate is recorded', async () => {
    const variance = await approvedVariance()
    const permitId = await permit()
    await relyOn(permitId, variance.applicationId)
    expect(await recordCertificate(variance)).toEqual({ ok: true, value: undefined })
    expect(await gateOf(permitId)).toEqual({ status: 'pass' })
  })

  it('passes for a relied decision whose classification needs no recording', async () => {
    const appeal = await decidedBoa(handle.db, world, { typeKey: BOA_ADMIN_TYPE })
    const permitId = await permit()
    const { linkReliance } = await import('@/features/boards/exercise')
    const linked = await linkReliance(
      handle.db,
      world.staff,
      { varianceApplicationId: appeal.applicationId, planningApplicationId: permitId },
      signal,
    )
    expect(linked).toMatchObject({ ok: true })
    expect(await gateOf(permitId)).toEqual({ status: 'pass' })
  })

  it('stores the reliance as a case link and ends it on resolution', async () => {
    const variance = await approvedVariance()
    const permitId = await permit()
    await relyOn(permitId, variance.applicationId)
    const resolved = await recordRelianceResolution(
      handle.db,
      world.staff,
      {
        varianceApplicationId: variance.applicationId,
        planningApplicationId: permitId,
        resolvedOn: d('2027-06-01'),
      },
      signal,
    )
    expect(resolved).toMatchObject({ ok: true })
    const links = await handle.db
      .select({ fromId: caseLinks.fromId, endedOn: caseLinks.endedOn })
      .from(caseLinks)
      .where(and(eq(caseLinks.toId, variance.applicationId), eq(caseLinks.linkKind, RELIANCE)))
    expect(links).toEqual([{ fromId: permitId, endedOn: '2027-06-01' }])
  })
})
