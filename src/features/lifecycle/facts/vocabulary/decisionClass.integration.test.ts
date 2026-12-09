import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { appealNodes, boardDecisions } from '@/db/schema'
import { chooseRoute, nodeRouteParent } from '@/features/appeals/routes'
import { decisionDocumentInput } from '@/features/decisions/decisionDocuments'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { availableMoves } from '@/features/lifecycle/runner/availableMoves'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_CLASS_APPEALS,
  XX_CLASS_REVIEW,
  XX_FORM_CLASS_APPEALS,
  XX_LEGISLATIVE_ROUTE,
  XX_QUASI_JUDICIAL_ROUTE,
} from '@/test/packs/xx/vocabulary/caseFactsAppeals'
import {
  decideAtHearing,
  markHeldByHand,
  openClassAppeal,
  scheduledHearing,
  setupClassWorld,
  submittedReview,
} from '@/test/packs/xx/vocabulary/caseFactsAppealWorld'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupClassWorld(handle.db, XX_CLASS_APPEALS)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function decidedReview(): Promise<{ target: CaseRef; nodeId: string }> {
  const target = await submittedReview(handle.db, world)
  const hearingId = await scheduledHearing(handle.db, world, target)
  await markHeldByHand(handle.db, hearingId)
  return { target, nodeId: await decideAtHearing(handle.db, world, target, hearingId) }
}

async function acceptBlockedBy(appeal: CaseRef): Promise<string[]> {
  const listed = await availableMoves(handle.db, appeal, world.staff, signal, at('2027-04-20'))
  if (!listed.some((m) => m.transitionKey === 'accept_appeal')) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'accept_appeal is not listed')
  }
  const blocked = await blockedMoves(handle.db, appeal, world.staff, signal, at('2027-04-20'))
  return blocked.find((b) => b.transitionKey === 'accept_appeal')?.reasons ?? []
}

describe('the class of a decision', () => {
  it('chooses the route listed for the class of the challenged decision', async () => {
    const { nodeId } = await decidedReview()
    const [node] = await handle.db.select().from(appealNodes).where(eq(appealNodes.id, nodeId))
    if (node === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no node')
    const chosen = await chooseRoute(
      handle.db,
      await nodeRouteParent(handle.db, node),
      { node: 'court_petition', row: node, finality: null },
      signal,
    )
    expect(chosen).toMatchObject({ ok: true, value: { key: XX_QUASI_JUDICIAL_ROUTE } })
    const legislative = await openClassAppeal(handle.db, world, {
      routeKey: XX_LEGISLATIVE_ROUTE,
      nodeId,
      appellantName: 'Abutting owner',
      filedOn: '2027-04-20',
    })
    expect(legislative).toEqual({ ok: false, error: 'route_not_allowed' })
  })

  it('lets an appeal move read its parent decision, skipping a superseded later one', async () => {
    const { target, nodeId } = await decidedReview()
    const opened = await openClassAppeal(handle.db, world, {
      routeKey: XX_QUASI_JUDICIAL_ROUTE,
      nodeId,
      appellantName: 'Abutting owner',
      filedOn: '2027-04-20',
    })
    if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, String(opened.error))
    const appeal: CaseRef = { kind: 'appeal', id: opened.value.appealId }
    expect(await acceptBlockedBy(appeal)).toEqual([])
    const amended = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'amend_text',
      {},
      at('2027-04-21'),
    )
    expect(amended).toMatchObject({ ok: true })
    expect(await acceptBlockedBy(appeal)).toEqual([
      "Not yet: the parent case's latest decision is quasi-judicial.",
    ])
    const retracted = await submitPanelForm(
      handle.db,
      world.staff,
      target,
      'retract_amendment',
      {},
      at('2027-04-22'),
    )
    expect(retracted).toMatchObject({ ok: true })
    expect(await acceptBlockedBy(appeal)).toEqual([])
  })

  it('names the class on the history line of the decision', async () => {
    const { target } = await decidedReview()
    const panel = await loadCasePanel(handle.db, target, world.staff, signal, at('2027-04-16'))
    const line = panel?.history.find((h) => h.text.startsWith('Decide'))
    expect(line?.text).toBe('Decide: Approved, April 15, 2027. Quasi-judicial.')
  })
})

describe('the class of a decision the board form records without a decision node effect', () => {
  it('routes an appeal of the board-form node by the class of its decide move', async () => {
    setActivePackForTest(XX_FORM_CLASS_APPEALS)
    const { nodeId } = await decidedReview()
    const opened = await openClassAppeal(handle.db, world, {
      routeKey: XX_QUASI_JUDICIAL_ROUTE,
      nodeId,
      appellantName: 'Abutting owner',
      filedOn: '2027-04-20',
    })
    expect(opened).toMatchObject({ ok: true })
  })
})

describe('appeal rights on the notice of a classed board decision', () => {
  it('states only the route serving the class of the decide move', async () => {
    const m = XX_FORM_CLASS_APPEALS.manifest
    setActivePackForTest({
      ...XX_FORM_CLASS_APPEALS,
      manifest: {
        ...m,
        classifications: m.classifications.map((c) =>
          c.key === XX_CLASS_REVIEW ? { ...c, appealRights: '' } : c,
        ),
      },
      appealRoutes: XX_FORM_CLASS_APPEALS.appealRoutes.map((r) => ({
        ...r,
        windowRuleKey: r.key === XX_LEGISLATIVE_ROUTE ? 'xx.bp.decision' : 'xx.zba.hearing',
      })),
    })
    const { target } = await decidedReview()
    const [decision] = await handle.db
      .select({ id: boardDecisions.id })
      .from(boardDecisions)
      .where(eq(boardDecisions.applicationId, target.id))
    const loaded = await decisionDocumentInput(handle.db, decision?.id ?? '', signal)
    if (!loaded.ok) throw new AppError(ErrorIds.DB_INVARIANT, loaded.error)
    expect(loaded.value.input.context.values['decision.appealRights']).toBe(
      'Variance hearing deadline: within 45 days after the decision (Vellmora Permit Act 7).',
    )
  })
})

describe('a decide move with a decision node effect, recorded through the board form', () => {
  it('writes one node, carrying both the move and the decision', async () => {
    const { target } = await decidedReview()
    const nodes = await handle.db
      .select()
      .from(appealNodes)
      .where(eq(appealNodes.applicationId, target.id))
    const [decision] = await handle.db
      .select({ id: boardDecisions.id })
      .from(boardDecisions)
      .where(eq(boardDecisions.applicationId, target.id))
    expect(nodes.map((n) => [n.kind, n.decisionId, n.caseTransitionId !== null])).toEqual([
      ['appeals_decision', decision?.id, true],
    ])
  })
})
