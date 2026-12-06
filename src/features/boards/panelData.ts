import { and, asc, desc, eq, gte } from 'drizzle-orm'
import type { Db } from '@/db/client'
import {
  acceptanceSchedules,
  applicationProfessionals,
  boardMeetings,
  selectmenCertifications,
} from '@/db/schema'
import { applicantParcelIds } from '@/features/abutters/applicantParcels'
import { type NoticeCostSummary, noticeCostSummary } from '@/features/abutters/noticeCosts'
import { listVersions } from '@/features/abutters/queries'
import { hasOpenRegeneration } from '@/features/abutters/staleList'
import { hasFullRecordAccess } from '@/features/access/roles'
import { type ApplicationStage, stageOf } from '@/features/applications/applicationStage'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { type BoardAcceptanceStep, boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { boardType } from '@/features/boards/boardFunctions'
import { boardOfApplication } from '@/features/boards/boardOf'
import { certificationPhrase } from '@/features/boards/certificationWords'
import { type MeetingEligibility, meetingEligibility } from '@/features/boards/meetingEligibility'
import { boardPanelClocks, boundByClassification } from '@/features/boards/panelClocks'
import { loadReceiptPanel, type ReceiptPanel } from '@/features/boards/receiptPanel'
import { boardForKind, missingBoardMessage } from '@/features/boards/townBoards'
import { applicationScope } from '@/features/determinations/applicable'
import { type DeterminationView, loadDeterminationPanel } from '@/features/determinations/panelView'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import type { BoardKind } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { displayIdsFor } from '@/features/parcels/displayId'
import { mayManageAbutters } from '@/features/rosters/manage'
import { townToday } from '@/features/town/today'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface BoardPanelData {
  applicationId: string
  boardKind: BoardKind
  boardName: string
  acceptance: BoardAcceptanceStep
  missingBoard: string | null
  state: string
  stage: ApplicationStage
  canRecord: boolean
  canManage: boolean
  canOpenLists: boolean
  canDetermine: boolean
  hasFilingLead: boolean
  acceptanceText: string | null
  acceptanceMeetingId: string | null
  acceptanceDate: string | null
  meetings: ({ id: string; date: string; text: string } & MeetingEligibility)[]
  today: string
  regional: {
    applies: boolean
    text: string | null
    summary: string
    options: { key: string; name: string }[]
    chosen: string[]
  }
  determinations: DeterminationView[]
  lists: {
    id: string
    version: number
    statusText: string
    drawnText: string
    issued: boolean
    draft: boolean
  }[]
  notice: NoticeCostSummary
  professionals: { id: string; text: string }[]
  professionalsApply: boolean
  parcels: string[]
  certification: { offered: boolean; history: string[] }
  exerciseText: string | null
  hasExercise: boolean
  receipt: ReceiptPanel | null
}

const PROFESSION_TEXT = {
  engineer: 'Engineer',
  architect: 'Architect',
  land_surveyor: 'Land surveyor',
  soil_scientist: 'Soil scientist',
} as const

const STALE_ISSUED = 'Issued, out of date. Draw and issue a new list.'

const LIST_STATUS = {
  draft: 'Draft',
  issued: 'Issued',
  superseded: 'Replaced',
  discarded: 'Discarded',
} as const

async function changePermissions(
  db: Db,
  actor: Actor,
  category: StateCategory,
  signal: AbortSignal,
) {
  if (isTerminalCategory(category)) {
    return { canRecord: false, canManage: false, canDetermine: false }
  }
  const [canRecord, canManage, canDetermine] = await Promise.all([
    hasCapability(db, actor.userId, 'board.record', signal),
    hasCapability(db, actor.userId, 'abutters.manage', signal),
    hasCapability(db, actor.userId, 'regional_impact.determine', signal),
  ])
  return { canRecord, canManage, canDetermine }
}

export async function loadBoardPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<BoardPanelData | null> {
  signal.throwIfAborted()
  if (!hasFullRecordAccess(actor)) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return null
  const boardKind = boardOfApplication(app)
  if (boardKind === null) return null
  const boardRow = await boardForKind(db, boardKind, signal)
  const today = await townToday(db, new Date(), signal)
  const pack = loadPack()
  const classification = pack.classifications.find((c) => c.key === app.typeBody.classification)
  const meetings =
    boardRow === null
      ? []
      : await db
          .select()
          .from(boardMeetings)
          .where(
            and(
              eq(boardMeetings.boardId, boardRow.id),
              eq(boardMeetings.status, 'scheduled'),
              gte(boardMeetings.meetingDate, today),
            ),
          )
          .orderBy(asc(boardMeetings.meetingDate))
  const eligible = await meetingEligibility(db, app, boardRow?.id ?? '', today, signal)
  const [schedule] = await db
    .select({ id: boardMeetings.id, date: boardMeetings.meetingDate })
    .from(acceptanceSchedules)
    .innerJoin(boardMeetings, eq(boardMeetings.id, acceptanceSchedules.meetingId))
    .where(eq(acceptanceSchedules.applicationId, applicationId))
  const { rules } = packRoles()
  const scope = applicationScope(app.typeBody)
  const determinations = await loadDeterminationPanel(db, applicationId, scope, signal)
  const versions = await listVersions(db, applicationId, signal)
  const stale = await hasOpenRegeneration(db, applicationId)
  const people = await db
    .select()
    .from(applicationProfessionals)
    .where(eq(applicationProfessionals.applicationId, applicationId))
  const parcelIds = await applicantParcelIds(db, applicationId, signal)
  const labels = await displayIdsFor(db, parcelIds)
  const panelClocks = await boardPanelClocks(db, applicationId)
  const permissions = await changePermissions(db, actor, app.stateCategory, signal)
  const certs = await db
    .select()
    .from(selectmenCertifications)
    .where(eq(selectmenCertifications.applicationId, applicationId))
    .orderBy(desc(selectmenCertifications.requestedOn))
  return {
    applicationId,
    boardKind,
    boardName: boardRow?.name ?? boardType(boardKind).label,
    acceptance: boardAcceptanceStep(app) ?? 'hearing_opens',
    missingBoard: boardRow === null ? missingBoardMessage(boardKind) : null,
    state: app.state,
    stage: stageOf({ ...app, state: app.stateKey }),
    ...permissions,
    canOpenLists: await mayManageAbutters(db, actor.userId, signal),
    hasFilingLead: boundByClassification(classification?.mandatoryRuleKeys, rules.filingLead),
    acceptanceText: schedule === undefined ? null : formatCivilDate(schedule.date),
    acceptanceMeetingId: schedule?.id ?? null,
    acceptanceDate: schedule?.date ?? null,
    meetings: meetings.map((m) => ({
      id: m.id,
      date: m.meetingDate,
      ...eligible(m),
      text: `${formatCivilDate(m.meetingDate)}, ${m.kind === 'special' ? 'special' : 'regular'} meeting`,
    })),
    today,
    ...determinations,
    lists: versions.map((v) => ({
      id: v.id,
      version: v.version,
      statusText: v.status === 'issued' && stale ? STALE_ISSUED : LIST_STATUS[v.status],
      drawnText: formatCivilDate(v.drawnOn),
      issued: v.status === 'issued',
      draft: v.status === 'draft',
    })),
    notice: await noticeCostSummary(db, applicationId, signal),
    professionals: people.map((p) => ({
      id: p.id,
      text: `${p.name}, ${PROFESSION_TEXT[p.profession]}${p.sealOnPlat ? ', seal on the plat' : ''}`,
    })),
    professionalsApply: classification?.abutters?.roles.includes('sealed_professional') === true,
    parcels: parcelIds.map((id) => labels.get(id) ?? 'Parcel'),
    certification: {
      offered: panelClocks.decisionOpen,
      history: certs.map(
        (c) => `${formatCivilDate(c.requestedOn)}: ${certificationPhrase(c.outcome)}`,
      ),
    },
    exerciseText:
      panelClocks.exerciseDue === null ? null : formatCivilDate(panelClocks.exerciseDue),
    hasExercise: boundByClassification(classification?.mandatoryRuleKeys, rules.appealsExercise),
    receipt: await loadReceiptPanel(
      db,
      {
        applicationId,
        scope,
        canRecord: permissions.canRecord,
        canManage: permissions.canManage,
      },
      signal,
    ),
  }
}
