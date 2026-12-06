import { and, eq, inArray, ne } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { CLOSURES_REVOKING_APPROVAL } from '@/features/applications/closureReasons'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { certificateRuleKey } from '@/features/clocks/followUpKeys'
import { feeBalance } from '@/features/ledger/feeBalance'
import { operativeDecisionMove } from '@/features/lifecycle/readers/outcomeMoves'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { activePack } from '@/features/packs/registry'

export interface RestrictionRefundDue {
  cents: number
  lines: { feeCode: string; label: string; paidCents: number }[]
  citation: { label: string; url: string }
}

const BEFORE_DECISION: readonly string[] = ['draft', 'submitted', 'under_review']
const FINAL_ACTION = 'final_action_taken'

async function hasOperativeFinalAction(db: DbOrTx, applicationId: string): Promise<boolean> {
  const rows = await db
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.startEvent, FINAL_ACTION),
        ne(clocks.status, 'superseded'),
      ),
    )
    .limit(1)
  return rows.length > 0
}

type ClockStatus = (typeof clocks.$inferSelect)['status']

const HELD: readonly ClockStatus[] = ['running', 'overdue', 'met']

async function restrictionHeld(db: DbOrTx, applicationId: string): Promise<boolean> {
  const key = certificateRuleKey()
  if (key === null) return false
  const [app] = await db
    .select({ closureReason: applications.closureReason })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const revoked = CLOSURES_REVOKING_APPROVAL.includes(app?.closureReason ?? '')
  const rows = await db
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, key),
        inArray(clocks.status, revoked ? [...HELD, 'stopped'] : [...HELD]),
      ),
    )
    .limit(1)
  return rows.length > 0
}

const OPEN_CATEGORIES: readonly string[] = ['intake', 'open']

async function undecidedRunnerCase(
  db: DbOrTx,
  applicationId: string,
  category: string,
): Promise<boolean> {
  if (!OPEN_CATEGORIES.includes(category)) return false
  return (await operativeDecisionMove(db, { kind: 'application', id: applicationId })) === null
}

async function undecided(db: DbOrTx, applicationId: string): Promise<boolean> {
  const row = await loadCaseRow(db, { kind: 'application', id: applicationId })
  if (row !== null && row.lifecycleKey !== null) {
    return await undecidedRunnerCase(db, applicationId, row.stateCategory)
  }
  const [app] = await db
    .select({ state: applications.state })
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (app === undefined) return true
  if (!BEFORE_DECISION.includes(app.state)) return false
  return !(await hasOperativeFinalAction(db, applicationId))
}

export async function restrictionFeeRefundDue(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<RestrictionRefundDue | null> {
  signal.throwIfAborted()
  const fee = activePack().restrictionFee
  if (fee === null) return null
  if (await undecided(db, applicationId)) return null
  if (await restrictionHeld(db, applicationId)) return null
  const codes = new Set([fee.filingFeeCode, fee.completionFeeCode])
  const lines = (await feeBalance(db, applicationId, signal)).lines
    .filter((l) => codes.has(l.feeCode) && l.paidCents > 0)
    .map((l) => ({ feeCode: l.feeCode, label: l.label, paidCents: l.paidCents }))
  if (lines.length === 0) return null
  return {
    cents: lines.reduce((sum, l) => sum + l.paidCents, 0),
    lines,
    citation: fee.citation,
  }
}
