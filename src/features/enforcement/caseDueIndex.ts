import { and, eq, exists, inArray, isNotNull, notInArray, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { citations, enforcementCases } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { citationStatesEnteredBy } from '@/features/citations/citationStage'
import { enforcementCaseVisibleTo } from '@/features/enforcement/access'
import { statesOffering } from '@/features/enforcement/caseLifecycle'
import { loadCasePlanInputs } from '@/features/enforcement/casePlanInputs'
import { type CasePlanInput, caseDue } from '@/features/enforcement/workPlan'
import type { CaseDue } from '@/features/enforcement/workPlanTypes'
import type { CivilDate } from '@/types/civilDate'

export interface CaseDueIndex {
  today: CivilDate
  inputs: ReadonlyMap<string, CasePlanInput>
  dues: ReadonlyMap<string, CaseDue>
}

function notWithdrawn() {
  const withdrawn = citationStatesEnteredBy('withdraw')
  return withdrawn.length === 0 ? undefined : notInArray(citations.state, withdrawn)
}

export async function loadCaseDueIndex(
  db: DbOrTx,
  actor: Actor | null,
  today: CivilDate,
  signal: AbortSignal,
): Promise<CaseDueIndex> {
  const cases = await db
    .select({ caseId: enforcementCases.id, status: enforcementCases.status })
    .from(enforcementCases)
    .where(
      and(
        enforcementCaseVisibleTo(actor),
        inArray(enforcementCases.state, statesOffering('resolve')),
        or(
          eq(enforcementCases.stateCategory, 'active'),
          and(
            eq(enforcementCases.stateCategory, 'open'),
            or(
              isNotNull(enforcementCases.cureRuleKey),
              exists(
                db
                  .select({ id: citations.id })
                  .from(citations)
                  .where(and(eq(citations.caseId, enforcementCases.id), notWithdrawn())),
              ),
            ),
          ),
        ),
      ),
    )
  const inputs = await loadCasePlanInputs(db, cases, today, signal)
  const dues = new Map<string, CaseDue>()
  for (const [caseId, input] of inputs) {
    const due = caseDue(input)
    if (due !== null) dues.set(caseId, due)
  }
  return { today, inputs, dues }
}
