import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { recordAdministrativeDecision } from '@/features/appeals/adminAppeals'
import { openAppeal } from '@/features/appeals/openAppeal'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import {
  applyCureProcedure,
  recordCureReturnReceipt,
  sendCureNotice,
} from '@/features/enforcement/cureNotices'
import { placeDevelopmentHold } from '@/features/enforcement/developmentHolds'
import { recordFinding } from '@/features/enforcement/findings'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { makeApplication, type PermitWorld } from '@/test/applicationFixtures'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { fileApplication } from '@/test/applicationParity'
import { setupBoardWorld } from '@/test/boardFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { addAgentParty } from '@/test/deliveryFixtures'
import { BOA_MEETINGS, publishBoardOfAppealsTypes } from '@/test/maineBoardOfAppealsFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'
import { ME_PACK } from './index'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const FOUND_NOW = new Date('2027-02-26T15:00:00Z')
const SENT_NOW = new Date('2027-03-02T15:00:00Z')
const LATER = new Date('2027-04-01T15:00:00Z')

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what}: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function heldShorelandCase(
  db: Db,
  world: PermitWorld,
): Promise<{ holdId: string; findingId: string }> {
  const opened = await openEnforcementCase(
    db,
    world.staff,
    { locationText: '12 Loon Cove Road', parcelId: world.parcelId },
    signal,
    FOUND_NOW,
  )
  const { caseId } = must(opened, 'open case')
  const status = { caseId, purpose: 'investigate' as const, expectedRowVersion: 1 }
  must(await moveEnforcementCase(db, world.staff, status, signal, FOUND_NOW), 'investigate')
  const finding = {
    caseId,
    provisionKind: 'zoning_ordinance' as const,
    provisionRef: 'Shoreland Zoning Ordinance Section 15',
    facts: 'Trees were cut inside the shoreland strip.',
    inspectionDate: '2027-02-20',
  }
  const { findingId } = must(
    await recordFinding(db, world.staff, finding, signal, FOUND_NOW),
    'finding',
  )
  const cure = { caseId, ruleKey: 'me.enf.cure' }
  must(await applyCureProcedure(db, world.staff, cure, signal), 'cure procedure')
  const notice = {
    caseId,
    findingIds: [findingId],
    owner: { name: 'Larkspur Family Trust', mailingAddress: '9 Fern Road, Vellmora' },
    occupant: 'none' as const,
    sentOn: d('2027-03-01'),
  }
  const store = (await makeTestStore()).store
  const { ids } = must(
    await sendCureNotice(db, store, world.staff, notice, signal, SENT_NOW),
    'cure notice',
  )
  const receipt = { cureNoticeId: ids[0] ?? '', receivedOn: d('2027-03-04') }
  must(await recordCureReturnReceipt(db, world.staff, receipt, signal, LATER), 'receipt')
  const placed = must(
    await placeDevelopmentHold(db, world.staff, { caseId, placedOn: d('2027-03-12') }, signal),
    'place hold',
  )
  return { holdId: placed.holdId, findingId }
}

const PERMIT_TYPE = 'MBI'

async function publishPermitType(db: Db, world: PermitWorld) {
  const classification = ME_PACK.manifest.classifications.find(
    (c) => c.key === 'me.building_permit',
  )
  await saveAndPublish(
    db,
    world.admin,
    'application_type',
    PERMIT_TYPE,
    appTypeBody({
      key: PERMIT_TYPE,
      prefix: PERMIT_TYPE,
      classification: 'me.building_permit',
      bindings: classification?.mandatoryRuleKeys ?? [],
      workflow: { substeps: [], closesOn: 'staff_closes', reviewRequired: false },
    }),
  )
}

export async function issuedPermit(db: Db, world: AppLifecycleWorld): Promise<string> {
  await publishPermitType(db, world)
  const made = await makeApplication(db, world, {}, at('2027-02-15'), PERMIT_TYPE)
  await fileApplication(db, world, made.applicationId, '2027-02-15')
  const mover = applicationMover(db, world)
  const steps = [
    { purpose: 'complete', on: '2027-02-17' },
    { purpose: 'decide', on: '2027-02-24', outcome: 'approved' },
    { purpose: 'issue', on: '2027-03-01' },
  ] as const
  for (const { on, ...request } of steps) {
    must(await mover.move(made.applicationId, world.staff, request, on), request.purpose)
  }
  return made.applicationId
}

export async function setupMaineAppealWorld(
  db: Db,
): Promise<{ world: AppLifecycleWorld; permit: string }> {
  const board = await setupBoardWorld(db, { zbaMeetings: BOA_MEETINGS })
  const world: AppLifecycleWorld = { ...board, reviewPanelId: '' }
  setActivePackForTest(ME_PACK)
  await publishBoardOfAppealsTypes(db, world)
  await addAgentParty(db, world)
  return { world, permit: await issuedPermit(db, world) }
}

interface BoardAppealOn {
  permit: string
  heardAsApplicationId?: string | undefined
  filedOn?: string
}

export async function fileBoardAppealOfAdministrativeDecision(
  db: Db,
  world: AppLifecycleWorld,
  on: BoardAppealOn,
) {
  const [row] = await db
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, on.permit))
  const root = await recordAdministrativeDecision(
    db,
    world.staff,
    { applicationNumber: row?.number ?? '', occurredOn: d('2027-04-15'), now: at('2027-04-15') },
    signal,
  )
  const nodeId = must(root, 'administrative decision').nodeId
  const filedOn = d(on.filedOn ?? '2027-04-20')
  return await db.transaction((tx) =>
    openAppeal(
      tx,
      world.staff,
      {
        routeKey: 'me.admin_to_boa',
        parent: { nodeId },
        filedOn,
        appellantName: 'Abutter',
        ...(on.heardAsApplicationId === undefined
          ? {}
          : { heardAsApplicationId: on.heardAsApplicationId }),
      },
      signal,
      at(filedOn),
    ),
  )
}

export async function boardAppealOfAdministrativeDecisionOn(
  db: Db,
  world: AppLifecycleWorld,
  on: BoardAppealOn,
): Promise<{ appealId: string; nodeId: string | null }> {
  return must(await fileBoardAppealOfAdministrativeDecision(db, world, on), 'board appeal')
}
