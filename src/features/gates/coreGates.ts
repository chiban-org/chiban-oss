import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import {
  applicationConditions,
  certificatesOfOccupancy,
  clocks,
  inspections,
  reviewAssignments,
} from '@/db/schema'
import { boardOfApplication } from '@/features/boards/boardOf'
import { type GateOutcome, registerGate } from '@/features/gates/registry'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export const CONDITIONS_GATE_KEY = 'conditions.blocking_met'
export const CLOSURE_GATE_KEY = 'closure.requirement_met'
export const REVIEWS_GATE_KEY = 'reviews.signed_off'

registerGate({
  key: REVIEWS_GATE_KEY,
  label: 'Assigned reviews signed off',
  kind: 'administrative',
  appliesTo: ['decided'],
  boundBy: null,
  evaluate: async (tx, app) => {
    if (boardOfApplication(app) !== null) return { status: 'pass' }
    const active = await tx
      .select({ status: reviewAssignments.status })
      .from(reviewAssignments)
      .where(
        and(
          eq(reviewAssignments.applicationId, app.id),
          isNull(reviewAssignments.removedAt),
          isNotNull(reviewAssignments.reviewerUserId),
        ),
      )
    if (
      active.length === 0 &&
      app.state === 'under_review' &&
      app.typeBody.workflow.reviewRequired !== false
    ) {
      return { status: 'blocked', reason: 'No reviewer is assigned.' }
    }
    const open = active.filter((a) => a.status !== 'signed_off')
    if (open.length === 0) return { status: 'pass' }
    return {
      status: 'blocked',
      reason:
        open.length === 1
          ? '1 assigned review is not signed off.'
          : `${open.length} assigned reviews are not signed off.`,
    }
  },
})

async function hasPassedFinal(tx: Tx, applicationId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: inspections.id })
    .from(inspections)
    .where(
      and(
        eq(inspections.applicationId, applicationId),
        eq(inspections.isFinal, true),
        eq(inspections.status, 'passed'),
      ),
    )
    .limit(1)
  return rows.length > 0
}

async function hasCertificate(tx: Tx, applicationId: string): Promise<boolean> {
  const rows = await tx
    .select({ id: certificatesOfOccupancy.id })
    .from(certificatesOfOccupancy)
    .where(eq(certificatesOfOccupancy.applicationId, applicationId))
    .limit(1)
  return rows.length > 0
}

const PASS: GateOutcome = { status: 'pass' }

async function openDeadlineOutcome(
  tx: Tx,
  applicationId: string,
  today: CivilDate,
): Promise<GateOutcome> {
  const open = await tx
    .select({
      ruleKey: clocks.ruleKey,
      ruleVersion: clocks.ruleVersion,
      currentDue: clocks.currentDue,
    })
    .from(clocks)
    .where(
      and(eq(clocks.applicationId, applicationId), inArray(clocks.status, ['running', 'overdue'])),
    )
  const pack = loadPack()
  const labels = open.flatMap((c) => {
    const rule = ruleByKey(pack, c.ruleKey, c.ruleVersion)
    if (rule.kind !== 'clock') return []
    const stillOpen = rule.clockType === 'action_due' || c.currentDue >= today
    return stillOpen ? [rule.label] : []
  })
  if (labels.length === 0) return PASS
  return { status: 'blocked', reason: `Open deadlines remain: ${[...new Set(labels)].join(', ')}.` }
}

registerGate({
  key: CLOSURE_GATE_KEY,
  label: 'Closing requirement met',
  kind: 'administrative',
  appliesTo: ['closed'],
  boundBy: null,
  evaluate: async (tx, app, today) => {
    const closesOn = app.typeBody.workflow.closesOn
    if (closesOn === 'final_action') return await openDeadlineOutcome(tx, app.id, today)
    if (closesOn === 'final_inspection_passed') {
      return (await hasPassedFinal(tx, app.id))
        ? PASS
        : { status: 'blocked', reason: 'No final inspection has passed.' }
    }
    if (closesOn === 'certificate_of_occupancy') {
      if (await hasCertificate(tx, app.id)) return PASS
      return (await hasPassedFinal(tx, app.id))
        ? { status: 'blocked', reason: 'No certificate of occupancy has been issued.' }
        : {
            status: 'blocked',
            reason:
              'No final inspection has passed, so the certificate of occupancy cannot be issued yet.',
          }
    }
    return PASS
  },
})

registerGate({
  key: CONDITIONS_GATE_KEY,
  label: 'Blocking conditions met',
  kind: 'administrative',
  appliesTo: ['issued'],
  boundBy: null,
  evaluate: async (tx, app) => {
    const unmet = await tx
      .select({ text: applicationConditions.textSnapshot })
      .from(applicationConditions)
      .where(
        and(
          eq(applicationConditions.applicationId, app.id),
          eq(applicationConditions.blocksIssuance, true),
          eq(applicationConditions.status, 'unmet'),
        ),
      )
    if (unmet.length === 0) return { status: 'pass' }
    return {
      status: 'blocked',
      reason: `Unmet conditions block issuance: ${unmet.map((u) => u.text.replace(/\.+$/, '')).join('; ')}.`,
    }
  },
})
