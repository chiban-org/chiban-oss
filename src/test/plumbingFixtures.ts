import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { getPublished } from '@/features/config/store'
import { moveApplication } from '@/features/lifecycle/kinds/applicationMoves'
import type { StatePack } from '@/features/packs/schema'
import { type MadeApplication, makeApplication } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { INSPECTION_NOW, type InspectionWorld } from '@/test/inspectionFixtures'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { XX_DIRECT_ISSUE_SWITCH, XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { xxPackWith } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export const PLUMBING_CLASSIFICATION = 'xx.internal_plumbing'
export const PLUMBING_TYPE = 'PL'

export const PLUMBING_PACK: StatePack = xxPackWith({
  roles: { classifications: { plumbingInspectorOwns: [PLUMBING_CLASSIFICATION] } },
  manifest: {
    lifecycles: XX_APPEAL_CASES.manifest.lifecycles,
    linkKinds: XX_APPEAL_CASES.manifest.linkKinds,
    holdKinds: XX_APPEAL_CASES.manifest.holdKinds,
    events: XX_APPEAL_CASES.manifest.events,
    rules: XX_APPEAL_CASES.manifest.rules,
    classifications: [
      ...XX_APPEAL_CASES.manifest.classifications,
      {
        key: PLUMBING_CLASSIFICATION,
        label: 'Internal plumbing',
        lifecycleKey: XX_PERMIT_KEY,
        mandatoryRuleKeys: [],
        boardKind: null,
        abutters: null,
        noticeRequirementKeys: [],
        requiredSubsteps: [],
        directIssueAllowed: true,
        hearing: 'required',
        recordingRequired: false,
        appealRights: 'A decision may be appealed under Vellmora Permit Act 9.',
      },
    ],
  },
  pack: {
    ruleAreas: XX_APPEAL_CASES.ruleAreas,
    appealRoutes: XX_APPEAL_CASES.appealRoutes,
  },
})

export async function publishPlumbingType(db: Db, w: InspectionWorld): Promise<void> {
  const electrical = await getPublished(db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(db, w.world.admin, 'application_type', PLUMBING_TYPE, {
    ...body,
    key: PLUMBING_TYPE,
    label: 'Internal plumbing permit',
    prefix: 'PL',
    classification: PLUMBING_CLASSIFICATION,
    bindings: [],
    workflow: {
      ...body.workflow,
      switches: { [XX_DIRECT_ISSUE_SWITCH]: true },
    },
  })
}

export async function issuedPlumbingPermit(db: Db, w: InspectionWorld): Promise<MadeApplication> {
  return await makeApplication(
    db,
    w.world,
    { state: 'issued', issuedOn: '2027-06-20' },
    INSPECTION_NOW,
    PLUMBING_TYPE,
  )
}

export async function plumbingPermitIssuedByMove(
  db: Db,
  w: InspectionWorld,
  issuer: Actor,
): Promise<string> {
  const made = await makeApplication(
    db,
    w.world,
    { state: 'submitted' },
    INSPECTION_NOW,
    PLUMBING_TYPE,
  )
  const moved = await db.transaction(async (tx) => {
    const app = await loadApplicationContext(tx, made.applicationId, signal)
    return await moveApplication(
      tx,
      issuer,
      {
        applicationId: made.applicationId,
        purpose: 'issue',
        expectedRowVersion: app?.rowVersion ?? 0,
        effectiveOn: '2027-06-20' as CivilDate,
      },
      signal,
      INSPECTION_NOW,
    )
  })
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, `issue: ${JSON.stringify(moved.error)}`)
  return made.applicationId
}

export const BUILDING_TYPE = 'XB'

export async function issuedBuildingPermit(db: Db, w: InspectionWorld): Promise<MadeApplication> {
  const electrical = await getPublished(db, 'application_type', 'EL', signal)
  const body = electrical?.body as ApplicationTypeBody
  await saveAndPublish(db, w.world.admin, 'application_type', BUILDING_TYPE, {
    ...body,
    key: BUILDING_TYPE,
    label: 'Building permit',
    prefix: 'XB',
    classification: 'xx.building_permit',
    bindings: ['xx.bp.decision'],
    workflow: { ...body.workflow, switches: {} },
  })
  return await makeApplication(
    db,
    w.world,
    { state: 'issued', issuedOn: '2027-06-20' },
    INSPECTION_NOW,
    BUILDING_TYPE,
  )
}
