import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { addAppealNode } from '@/features/appeals/graph'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { toGraphNodes } from '@/features/decisions/decisionView'
import type { ScenarioDecisionCase } from '@/features/packs/schema'
import { loadPortalBoardRecord } from '@/features/portal/boardRecord'
import type { AppealFilingCase, AppealStep } from '@/test/packSuite/appealCases'
import { decidedBoardCase } from '@/test/packSuite/boardFlow'
import { atSuiteTime } from '@/test/packSuite/clock'
import { deliverEveryRow, documentSections, fileOn } from '@/test/packSuite/decisions'
import type { PinSection } from '@/test/packSuite/pins'
import { graphRows } from '@/test/packSuite/renderBoard'
import type { SuiteWorld } from '@/test/packSuite/world'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const DECISION_NODE_KINDS = ['appeals_decision', 'planning_decision']

function decisionCaseOf(world: SuiteWorld, c: AppealFilingCase): ScenarioDecisionCase {
  const found = world.suite.scenarios.decisions.find((each) => each.label === c.decision.label)
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no decision case ${c.decision.label}`)
  }
  return c.decision.finalMunicipalApproval === null
    ? found
    : { ...found, finalMunicipalApproval: c.decision.finalMunicipalApproval }
}

async function stageSections(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  stage: string,
): Promise<PinSection[]> {
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, applicationId), signal)
  const portal = await loadPortalBoardRecord(db, world.applicant, applicationId, signal)
  if (!portal.ok) throw new AppError(ErrorIds.DB_INVARIANT, `portal record: ${portal.error}`)
  return [
    { title: `${stage}: appeal graph`, rows: graphRows(nodes) },
    {
      title: `${stage}: timeliness`,
      rows: nodes.map((node) => [
        node.kindLabel,
        node.dateText,
        node.untimely ? 'Filed late' : 'On time',
      ]),
    },
    { title: `${stage}: portal deadlines`, rows: portal.value.deadlines.map((line) => [line]) },
  ]
}

async function nodeIdFor(
  db: Db,
  applicationId: string,
  parent: 'decision' | 'previous',
  previousId: string | null,
): Promise<string> {
  if (parent === 'previous' && previousId !== null) return previousId
  const rows = await loadGraphNodeRows(db, applicationId)
  const node = rows.filter((row) => DECISION_NODE_KINDS.includes(row.kind)).at(-1)
  if (node === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no decision node')
  return node.id
}

async function applyStep(
  db: Db,
  world: SuiteWorld,
  ids: { applicationId: string; decisionId: string },
  step: AppealStep,
  context: { appellantName: string; previousId: string | null; votedOn: CivilDate },
): Promise<string | null> {
  const now = atSuiteTime(step.on)
  if (step.kind === 'written_decision_filed') {
    await documentSections(db, world, ids.decisionId)
    await deliverEveryRow(db, world, ids.applicationId, addDays(context.votedOn, 1))
    await fileOn(db, world, ids, step.on)
    return context.previousId
  }
  const added = await addAppealNode(
    db,
    world.staff,
    {
      parentId: await nodeIdFor(db, ids.applicationId, step.parent, context.previousId),
      kind: step.kind,
      occurredOn: step.on,
      appellantName: context.appellantName,
      ...(step.outcome === null ? {} : { outcome: step.outcome }),
    },
    signal,
    now,
  )
  if (!added.ok) throw new AppError(ErrorIds.DB_INVARIANT, `${step.kind}: ${added.error}`)
  return added.value.nodeId
}

export async function appealFilingPin(
  db: Db,
  world: SuiteWorld,
  c: AppealFilingCase,
): Promise<PinSection[]> {
  const decisionCase = decisionCaseOf(world, c)
  const decided = await decidedBoardCase(db, world, decisionCase)
  if (c.thenApprovedLast !== null) await decidedBoardCase(db, world, c.thenApprovedLast)
  const sections = await stageSections(db, world, decided.applicationId, 'After the decision')
  let previousId: string | null = null
  for (const step of c.steps) {
    previousId = await applyStep(db, world, decided, step, {
      appellantName: c.appellantName,
      previousId,
      votedOn: decisionCase.board.hearing.meetingOn,
    })
    sections.push(...(await stageSections(db, world, decided.applicationId, step.stage)))
  }
  return sections
}
