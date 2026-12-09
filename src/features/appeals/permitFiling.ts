import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { lastReturnToIssued, pastHoldCovered } from '@/features/enforcement/holdSpans'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { packRoles } from '@/features/packs/roles'
import type { AppealRoute } from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { challengesAnIssue } from './issuingMove'
import type { LockedParent } from './openParent'
import { acceptsAppealOnCases } from './permitAcceptance'

export async function appealsThePermit(
  tx: Tx,
  parent: LockedParent,
  route: AppealRoute,
): Promise<boolean> {
  if ('transitions' in route.from) return await challengesAnIssue(tx, parent.targetTransitionId)
  if (route.node !== 'board_appeal' || parent.node?.kind !== 'administrative_decision') return false
  const row = await loadCaseRow(tx, parent.case)
  return (
    row !== null &&
    (await acceptsAppealOnCases(tx, { id: parent.case.id, stateCategory: row.stateCategory }))
  )
}

export async function filingDateRefusal(
  tx: Tx,
  parent: LockedParent,
  filedOn: CivilDate,
): Promise<'filed_during_hold' | 'before_reinstatement' | null> {
  if (packRoles().holds.enforcementSuspension === null) return null
  const [app] = await tx
    .select({ id: applications.id, issuedOn: applications.issuedOn })
    .from(applications)
    .where(eq(applications.id, parent.case.id))
  const returned =
    app === undefined
      ? null
      : await lastReturnToIssued(tx, { id: app.id, issuedOn: app.issuedOn as CivilDate | null })
  if (returned === null || compareCivil(filedOn, returned as CivilDate) >= 0) return null
  return (await pastHoldCovered(tx, parent.case.id, filedOn))
    ? 'filed_during_hold'
    : 'before_reinstatement'
}
