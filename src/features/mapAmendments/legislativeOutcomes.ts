import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  applications,
  type DecisionCondition,
  legislativeActions,
  mapAmendmentRecommendations,
  operationOfLawOutcomes,
  parcels,
  projects,
} from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { liveFiredOutcome } from '@/features/applications/firedOutcomes'
import { boardOfApplication } from '@/features/boards/boardOf'
import { legislativeBoardOf } from '@/features/boards/legislativeBoard'
import {
  clockOperationOfLawEffects,
  recommendationFinalBody,
} from '@/features/clocks/operationOfLawRule'
import type { PublicPage } from '@/features/hearings/publicMeetings'
import type { DecisionOutcome } from '@/features/packs/schema'
import { boardShort, legislativeBoardShort } from '@/features/packs/vocabulary'
import type { LatestDecision } from '@/features/parcels/boardOutcomes'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'
import { legislativeOutcomeLabel } from './outcomeLabel'
import { latestRecommendation, recommendationRowsOf } from './recommendationRows'
import {
  isDecidingResult,
  type LegislativeResult,
  nodeOutcomeOfLegislative,
  nodeOutcomeOfRecommendation,
  type RecommendationResult,
} from './recommendationTypes'

const RECOMMENDED: Readonly<Record<RecommendationResult, string>> = {
  approve: 'recommended approval',
  approve_with_conditions: 'recommended approval with conditions',
  disapprove: 'recommended disapproval',
  tie: 'tied',
  none: 'made no recommendation',
}

const ACTED: Readonly<Record<LegislativeResult, string>> = {
  adopted: 'adopted the amendment',
  adopted_with_conditions: 'adopted the amendment with conditions',
  denied: 'denied the amendment',
}

export interface PublicLegislativeOutcome {
  applicationId: string
  applicationNumber: string
  outcome: DecisionOutcome
  result: string
  text: string
  decidedOn: CivilDate
  parcel: { id: string; address: string | null }
}

export const LEGISLATIVE_PAGE_SIZE = 20

async function commissionShort(db: DbOrTx, applicationId: string): Promise<string> {
  const app = await loadApplicationContext(db, applicationId, new AbortController().signal)
  const kind = app === null ? null : boardOfApplication(app)
  return kind === null ? 'The commission' : boardShort(kind)
}

export async function recommendationLines(db: DbOrTx, applicationId: string): Promise<string[]> {
  const rows = (await recommendationRowsOf(db, applicationId)).reverse()
  if (rows.length === 0) return []
  const short = await commissionShort(db, applicationId)
  return rows.map((r) =>
    r.result === 'none'
      ? `The case went to the ${legislativeBoardShort()} without a recommendation on ${formatCivilDate(r.votedOn)}.`
      : `${short} ${RECOMMENDED[r.result]}, voted ${formatCivilDate(r.votedOn)}.`,
  )
}

async function actionOf(db: DbOrTx, applicationId: string) {
  const [row] = await db
    .select()
    .from(legislativeActions)
    .where(eq(legislativeActions.applicationId, applicationId))
  return row ?? null
}

async function firedFinalOf(db: DbOrTx, applicationId: string) {
  const fired = await liveFiredOutcome(db, applicationId)
  return fired?.result === 'recommendation_final' ? fired : null
}

export async function legislativeLines(db: DbOrTx, applicationId: string): Promise<string[]> {
  const action = await actionOf(db, applicationId)
  if (action !== null) {
    return [
      `${legislativeBoardShort()} ${ACTED[action.result]}, final vote ${formatCivilDate(action.votedOn)}.`,
    ]
  }
  const fired = await firedFinalOf(db, applicationId)
  if (fired === null) return []
  const on = fired.legalEffectiveOn ?? fired.firedOn
  return [`The recommendation became final by operation of law on ${formatCivilDate(on)}.`]
}

async function firedDecision(db: DbOrTx, applicationId: string): Promise<LatestDecision | null> {
  const fired = await firedFinalOf(db, applicationId)
  const recommendation = await latestRecommendation(db, applicationId)
  if (fired === null || recommendation === null || !isDecidingResult(recommendation.result)) {
    return null
  }
  const app = await loadApplicationContext(db, applicationId, new AbortController().signal)
  if (app === null) return null
  const commission = recommendationFinalBody(clockOperationOfLawEffects(fired)) === 'commission'
  const kind = commission ? boardOfApplication(app) : legislativeBoardOf(app)
  if (kind === null) return null
  return {
    applicationId,
    outcome: nodeOutcomeOfRecommendation(recommendation.result),
    boardKind: kind,
    votedOn: (fired.legalEffectiveOn ?? fired.firedOn) as CivilDate,
    filedOn: null,
    conditions: recommendation.conditions,
    label: legislativeOutcomeLabel(
      'operation_of_law',
      nodeOutcomeOfRecommendation(recommendation.result),
    ).label,
  }
}

async function actionDecision(db: DbOrTx, applicationId: string): Promise<LatestDecision | null> {
  const action = await actionOf(db, applicationId)
  if (action === null) return null
  const app = await loadApplicationContext(db, applicationId, new AbortController().signal)
  const kind = app === null ? null : legislativeBoardOf(app)
  if (kind === null) return null
  return {
    applicationId,
    outcome: nodeOutcomeOfLegislative(action.result),
    boardKind: kind,
    votedOn: action.votedOn as CivilDate,
    filedOn: null,
    conditions: action.conditions,
    label: legislativeOutcomeLabel('legislative_action', nodeOutcomeOfLegislative(action.result))
      .label,
  }
}

export async function latestLegislativeOutcomes(
  db: DbOrTx,
  applicationIds: readonly string[],
): Promise<Map<string, LatestDecision>> {
  const outcomes = new Map<string, LatestDecision>()
  if (applicationIds.length === 0) return outcomes
  const recommended = await db
    .selectDistinct({ applicationId: mapAmendmentRecommendations.applicationId })
    .from(mapAmendmentRecommendations)
    .where(inArray(mapAmendmentRecommendations.applicationId, [...applicationIds]))
  for (const { applicationId } of recommended) {
    const outcome =
      (await actionDecision(db, applicationId)) ?? (await firedDecision(db, applicationId))
    if (outcome !== null) outcomes.set(applicationId, outcome)
  }
  return outcomes
}

export async function conditionsInForce(
  db: DbOrTx,
  applicationId: string,
): Promise<DecisionCondition[]> {
  const action = await actionOf(db, applicationId)
  if (action !== null) return action.conditions
  if ((await firedFinalOf(db, applicationId)) === null) return []
  return (await latestRecommendation(db, applicationId))?.conditions ?? []
}

async function decidedApplicationIds(db: DbOrTx): Promise<string[]> {
  const acted = await db
    .select({ applicationId: legislativeActions.applicationId })
    .from(legislativeActions)
  const fired = await db
    .select({ applicationId: operationOfLawOutcomes.applicationId })
    .from(operationOfLawOutcomes)
    .where(
      and(
        eq(operationOfLawOutcomes.result, 'recommendation_final'),
        isNull(operationOfLawOutcomes.supersededAt),
      ),
    )
  return [...new Set([...acted, ...fired].map((r) => r.applicationId))]
}

export async function loadPublicLegislativeOutcomes(
  db: DbOrTx,
  options: { page: number },
  signal: AbortSignal,
): Promise<{ outcomes: PublicLegislativeOutcome[]; page: PublicPage }> {
  signal.throwIfAborted()
  const page = Math.max(1, Math.floor(options.page))
  const ids = await decidedApplicationIds(db)
  const latest = await latestLegislativeOutcomes(db, ids)
  if (latest.size === 0) return { outcomes: [], page: { page, hasNext: false } }
  const rows = await db
    .select({
      id: applications.id,
      number: applications.number,
      parcelId: projects.parcelId,
      address: parcels.siteAddress,
    })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .leftJoin(parcels, eq(parcels.id, projects.parcelId))
    .where(inArray(applications.id, [...latest.keys()]))
    .orderBy(asc(applications.number))
  const outcomes = await Promise.all(
    rows.map(async (row): Promise<PublicLegislativeOutcome> => {
      const decision = latest.get(row.id) as LatestDecision
      const lines = await legislativeLines(db, row.id)
      return {
        applicationId: row.id,
        applicationNumber: row.number,
        outcome: decision.outcome,
        result: decision.label ?? 'Decided',
        text: lines[0] ?? '',
        decidedOn: decision.votedOn,
        parcel: { id: row.parcelId, address: row.address },
      }
    }),
  )
  outcomes.sort((a, b) => b.decidedOn.localeCompare(a.decidedOn))
  const start = (page - 1) * LEGISLATIVE_PAGE_SIZE
  return {
    outcomes: outcomes.slice(start, start + LEGISLATIVE_PAGE_SIZE),
    page: { page, hasNext: outcomes.length > start + LEGISLATIVE_PAGE_SIZE },
  }
}
