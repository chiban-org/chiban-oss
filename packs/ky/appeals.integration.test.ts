import { KY_PACK } from '@packs/ky'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import { addAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { recordCourtRuling } from '@/features/appeals/courtRuling'
import { addAppealNode } from '@/features/appeals/graph'
import { type OpenAppealInput, openAppeal } from '@/features/appeals/openAppeal'
import { adoptStarter } from '@/features/config/adoptStarter'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { larkhavenWorld } from '@/test/kyBoardOfAdjustmentFixtures'
import { firedRecommendation, setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import type { SuiteWorld } from '@/test/packSuite/world'
import { postAction, postMoveForm } from '@/test/panelForm'
import { pausedAfterFirstRead } from '@/test/pausedRead'
import type { CivilDate } from '@/types/civilDate'
import { appealsOn, at, linksTo, newestNode, nodeRow, permitRow } from './appealCase.fixtures'
import '@/features/packs/registryAbutters'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: SuiteWorld

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: unknown }): T {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result.error)}`)
  return result.value
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a Kentucky administrative appeal to the Board of Adjustment', () => {
  let adminDecision: string

  beforeEach(async () => {
    handle = await makeTestDb()
    world = await larkhavenWorld(handle.db)
    unwrap(await adoptStarter(handle.db, world.admin, 'ky.starter.boa_admin_appeal', signal))
    setActivePackForTest({
      ...KY_PACK,
      appealRoutes: KY_PACK.appealRoutes.map(({ excludedClassifications, ...route }) => {
        void excludedClassifications
        return route
      }),
    })
    const permit = await makeApplication(handle.db, world, { state: 'issued' }, at('2027-03-01'))
    adminDecision = unwrap(
      await addAdministrativeDecision(
        handle.db,
        world.staff,
        { applicationId: permit.applicationId, occurredOn: d('2027-04-01'), now: at('2027-04-02') },
        signal,
      ),
    ).nodeId
  })

  async function appealApplication(noticeReceivedOn: string): Promise<string> {
    const values = {
      applicant_name: 'Lee Abbott',
      appellant_interest: 'I own the adjoining lot',
      decision_appealed: 'Zoning permit',
      notice_received_on: noticeReceivedOn,
      decision_date: '2027-04-01',
      grounds: 'The use is not permitted',
    }
    const made = await makeApplication(handle.db, world, { values }, at('2027-05-10'), 'AA')
    return made.applicationId
  }

  async function openKy(routeKey: string, filedOn: string, extra: Partial<OpenAppealInput>) {
    const input: OpenAppealInput = {
      routeKey,
      parent: { nodeId: adminDecision },
      filedOn: d(filedOn),
      appellantName: 'Lee Abbott',
      ...extra,
    }
    return await handle.db.transaction((tx) =>
      openAppeal(tx, world.staff, input, signal, at(filedOn)),
    )
  }

  it("dates a board appeal window from the appellant's receipt of the decision", async () => {
    const appealApp = await appealApplication('2027-04-20')
    const { nodeId } = unwrap(
      await openKy('ky.admin_to_boa', '2027-05-10', {
        heardAsApplicationId: appealApp,
        receivedOn: d('2027-04-20'),
      }),
    )
    expect(await nodeRow(handle.db, nodeId ?? '')).toMatchObject({ untimely: false })
  })
})

describe('a Kentucky court petition against a map amendment', () => {
  let mapAmendment: string
  let firedNode: string

  beforeEach(async () => {
    handle = await makeTestDb()
    world = await setupKyFollowUps(handle.db)
    mapAmendment = await firedRecommendation({
      commissionVotedOn: d('2027-05-17'),
      result: 'approve',
      conditions: [],
      sweepOn: d('2027-08-17'),
    })
    firedNode = (await newestNode(handle.db, 'legislative_decision'))?.id ?? ''
  })

  async function fileCourtPetition(filedOn: string) {
    const posted = await postAction(
      handle.db,
      world.staff,
      addAppealNodeAction,
      { parentId: firedNode, kind: 'court_petition', occurredOn: filedOn, linked: 'no' },
      at(filedOn),
    )
    if (!posted.ok) return posted
    const [appeal] = await appealsOn(handle.db, mapAmendment)
    return { ok: true as const, value: { appealId: appeal?.id ?? '' } }
  }

  async function lateCouncilDenial(enteredOn: string) {
    const [row] = await handle.db.query.applications.findMany({
      where: (a, { eq }) => eq(a.id, mapAmendment),
    })
    return await postMoveForm(handle.db, world.staff, {
      ref: { kind: 'application', id: mapAmendment },
      transitionKey: 'final_action_late',
      rowVersion: row?.rowVersion ?? 0,
      values: {
        voted_on: '2027-08-05',
        outcome: 'denied',
        motion: 'Motion to deny.',
        votes_for: 5,
        votes_against: 2,
        votes_abstain: 0,
        votes_recused: 0,
        body_size: 7,
        basis: 'commission_record',
        findings: 'The amendment does not agree with the comprehensive plan.',
      },
      now: at(enteredOn),
    })
  }

  it('refuses a late council vote while a court petition case targets the fired outcome', async () => {
    unwrap(await fileCourtPetition('2027-08-18'))
    expect(await lateCouncilDenial('2027-08-20')).toEqual({
      ok: false,
      error: 'Court petition open against Recommendation final by operation of law.',
    })
    expect(await appealsOn(handle.db, mapAmendment)).toEqual([
      expect.objectContaining({ lifecycleKey: 'ky.court_petition', state: 'filed' }),
    ])
    expect(await permitRow(handle.db, mapAmendment)).toMatchObject({ state: 'final_by_law' })
  })

  it('admits the same late council vote once the court rules on the petition', async () => {
    unwrap(await fileCourtPetition('2027-08-18'))
    const petition = await newestNode(handle.db, 'court_petition')
    const ruling = {
      petitionId: petition?.id ?? '',
      ruledOn: d('2027-08-19'),
      outcome: 'dismissed' as const,
    }
    unwrap(await recordCourtRuling(handle.db, world.staff, ruling, signal, at('2027-08-19')))
    expect(await lateCouncilDenial('2027-08-20')).toMatchObject({ ok: true })
    expect(await appealsOn(handle.db, mapAmendment)).toEqual([
      expect.objectContaining({ state: 'ruled' }),
    ])
  })

  it('links the petition by ky.appeal_of from the appeal case', async () => {
    const { appealId } = unwrap(await fileCourtPetition('2027-08-18'))
    expect(await linksTo(handle.db, mapAmendment)).toContainEqual(
      expect.objectContaining({ linkKind: 'ky.appeal_of', fromKind: 'appeal', fromId: appealId }),
    )
  })

  it('never leaves a petition case behind a retired decision', async () => {
    let superseded: Awaited<ReturnType<typeof lateCouncilDenial>> | null = null
    const paused = pausedAfterFirstRead(handle.db, appealNodes, async () => {
      superseded = await lateCouncilDenial('2027-08-20')
    })
    const filed = await addAppealNode(
      paused,
      world.staff,
      { parentId: firedNode, kind: 'court_petition', occurredOn: d('2027-08-18') },
      signal,
      at('2027-08-20'),
    )
    expect(superseded).toMatchObject({ ok: true })
    expect(filed).toMatchObject({ ok: false })
    expect(await appealsOn(handle.db, mapAmendment)).toEqual([])
    expect(
      (await linksTo(handle.db, mapAmendment)).filter((l) => l.linkKind === 'ky.appeal_of'),
    ).toEqual([])
  })
})
