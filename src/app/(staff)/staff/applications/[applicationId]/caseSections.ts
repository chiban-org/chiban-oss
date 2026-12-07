import { loadPendingPetitions, type PendingPetitions } from '@/features/appeals/pendingPetitions'
import { appealHintWording } from '@/features/applications/appealHoldGate'
import type { ApplicationContext } from '@/features/applications/context'
import { loadApplicationContext } from '@/features/applications/context'
import { hasCapability } from '@/features/authz/capabilities'
import { boardAcceptanceStep } from '@/features/boards/acceptanceStep'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import {
  type LegislativeHearingLine,
  loadLegislativeHearingLines,
} from '@/features/hearings/legislativeHearingLines'
import {
  type CouncilHearingNotices,
  loadCouncilHearingNotices,
} from '@/features/hearings/legislativeHearingNotices'
import { hearingGateOf } from '@/features/hearings/legislativeHearings'
import { type CasePanelView, loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import {
  noticePropertyLocation,
  requiresPropertyLocation,
} from '@/features/notices/propertyLocation'
import { noticeRequirementRules } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { StaffContext } from '@/server/requireStaff'
import type { CivilDate } from '@/types/civilDate'

export interface CaseSections {
  panel: CasePanelView
  canRecord: boolean
  today: CivilDate
  location: { text: string | null } | null
  court: PendingPetitions
  legislative: {
    hearings: LegislativeHearingLine[]
    notices: CouncilHearingNotices[]
    offersHearing: boolean
  } | null
}

function recordableHere(panel: CasePanelView, app: ApplicationContext): CasePanelView {
  if (boardAcceptanceStep(app) === 'board_vote') return panel
  return { ...panel, moves: panel.moves.filter((m) => m.form !== 'board_acceptance') }
}

export async function loadCaseSections(
  ctx: StaffContext,
  applicationId: string,
): Promise<CaseSections | null> {
  const { db, actor, signal } = ctx
  const loaded = await loadCasePanel(db, { kind: 'application', id: applicationId }, actor, signal)
  const app = loaded === null ? null : await loadApplicationContext(db, applicationId, signal)
  if (loaded === null || app === null) return null
  const wording = await appealHintWording(db, app)
  const recordable = recordableHere(loaded, app)
  const panel = {
    ...recordable,
    moves: recordable.moves.map((m) => ({ ...m, hints: m.hints.map(wording) })),
  }
  const classification = loadPack().classifications.find(
    (c) => c.key === app.typeBody.classification,
  )
  const today = await townToday(db, new Date(), signal)
  const asksLocation =
    classification !== undefined && requiresPropertyLocation(noticeRequirementRules(classification))
  return {
    panel,
    canRecord: await hasCapability(db, actor.userId, 'board.record', signal),
    today,
    location: asksLocation
      ? { text: (await noticePropertyLocation(db, applicationId)) || null }
      : null,
    court: await loadPendingPetitions(db, applicationId),
    legislative:
      legislativeBoardOf(app) === null
        ? null
        : {
            hearings: await loadLegislativeHearingLines(db, applicationId),
            notices: await loadCouncilHearingNotices(db, applicationId, today, signal),
            offersHearing:
              panel.state.category === 'open' &&
              (await db.transaction((tx) => hearingGateOf(tx, applicationId, signal))).ok,
          },
  }
}
