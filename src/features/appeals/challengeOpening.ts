import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { Tx } from '@/db/client'
import { appeals } from '@/db/schema'
import { markClockMet } from '@/features/clocks/startClocks'
import type { RecordedMove } from '@/features/lifecycle/kinds/registry'
import { endLink, linksOf } from '@/features/lifecycle/links/caseLinks'
import { stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { activePack } from '@/features/packs/registry'
import type { AppealNodeKind, AppealRoute } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import {
  challengeNodeOf,
  followedNodeId,
  isStayed,
  type NodeRow,
  nodeById,
  setNodeStatus,
  writeCaseNode,
} from './challengeNodes'
import { linkedNodeFor } from './decisionNodes'
import { filingWindowDue } from './noticeWindow'
import { finalityForRoutes } from './routeWindow'

const OpeningSchema = z.object({
  opening: z.object({
    parentNodeId: z.string().nullable(),
    heardAsApplicationId: z.string().nullable(),
    linkedComponent: z.boolean(),
  }),
})
type Opening = z.infer<typeof OpeningSchema>['opening']

async function routeOf(tx: Tx, appealId: string): Promise<AppealRoute | null> {
  const [row] = await tx
    .select({ routeKey: appeals.routeKey })
    .from(appeals)
    .where(eq(appeals.id, appealId))
  return activePack().appealRoutes.find((r) => r.key === row?.routeKey) ?? null
}

async function untimelyFiling(
  tx: Tx,
  parent: NodeRow,
  filing: { route: AppealRoute; opening: Opening; filedOn: CivilDate },
  signal: AbortSignal,
): Promise<boolean> {
  const { route, opening, filedOn } = filing
  const ruleKey = route.windowRuleKey
  if (ruleKey === null) return false
  const finality = await finalityForRoutes(tx, parent, [route], signal)
  const due = await filingWindowDue(
    tx,
    parent,
    {
      appealApplicationId: opening.heardAsApplicationId,
      startsFromReceipt: route.windowStartsFrom === 'appellant_notice_receipt',
      clockApplicationId: parent.applicationId,
      ruleKey,
      finality,
    },
    signal,
  )
  if (parent.applicationId !== null) {
    await markClockMet(tx, parent.applicationId, ruleKey, filedOn, signal)
  }
  return compareCivil(filedOn, due) > 0
}

async function writeChallenge(
  tx: Tx,
  move: RecordedMove,
  opening: Opening,
  signal: AbortSignal,
): Promise<void> {
  const route = await routeOf(tx, move.case.id)
  const kind: AppealNodeKind | null = route?.node ?? null
  if (route === null || kind === null || opening.parentNodeId === null) return
  const parent = await nodeById(tx, opening.parentNodeId)
  if (parent === null) return
  const untimely = await untimelyFiling(
    tx,
    parent,
    { route, opening, filedOn: move.effectiveOn },
    signal,
  )
  await writeCaseNode(
    tx,
    {
      kind,
      appealId: move.case.id,
      applicationId: opening.heardAsApplicationId ?? parent.applicationId,
      parentId: followedNodeId(parent, kind),
      linkedPlanningNodeId: linkedNodeFor(parent, { kind }),
      occurredOn: move.effectiveOn,
      outcome: null,
      stayed: await isStayed(tx, parent, kind),
      untimely,
      caseTransitionId: move.transitionId,
    },
    move.recordedBy,
    signal,
  )
}

async function endChallengeLinks(tx: Tx, move: RecordedMove): Promise<void> {
  const route = await routeOf(tx, move.case.id)
  if (route?.linkKind === undefined) return
  for (const link of await linksOf(tx, move.case)) {
    const fromAppeal = link.fromKind === move.case.kind && link.fromId === move.case.id
    if (fromAppeal && link.linkKind === route.linkKind) {
      await endLink(tx, link.id, move.effectiveOn)
    }
  }
}

async function closeChallenge(tx: Tx, move: RecordedMove): Promise<void> {
  if (move.toState === null || stateOf(move.lifecycle, move.toState).terminal !== true) return
  await endChallengeLinks(tx, move)
  const node = await challengeNodeOf(tx, move.case.id)
  if (node === null || (node.status !== 'open' && node.status !== 'stayed')) return
  await setNodeStatus(
    tx,
    node.id,
    move.transition.purpose === 'withdraw' ? 'withdrawn' : 'resolved',
  )
}

export async function appealAfterMove(
  tx: Tx,
  move: RecordedMove,
  signal: AbortSignal,
): Promise<void> {
  const opening = OpeningSchema.safeParse(move.kindInput)
  if (opening.success) await writeChallenge(tx, move, opening.data.opening, signal)
  await closeChallenge(tx, move)
}
