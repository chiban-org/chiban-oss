import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { loadGraphNodeRows } from '@/features/appeals/graphNodeRows'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { toGraphNodes } from '@/features/decisions/decisionView'
import { firedMoveOf } from '@/features/lifecycle/readers/outcomeMoves'
import { getPortalApplicationView } from '@/features/portal/portalView'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { clockRows, stateRows } from '@/test/packSuite/renderApplication'
import { graphRows } from '@/test/packSuite/renderBoard'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export async function firedRows(db: Db, id: string): Promise<(string | null)[][]> {
  const fired = await firedMoveOf(db, { kind: 'application', id })
  if (fired === null) return [['none']]
  return [
    ['Result', fired.transitionKey],
    ['Due', fired.dueOn],
    ['Fired', fired.firedOn],
    ['Legal date', fired.effectiveOn],
  ]
}

export async function pinAt(
  db: Db,
  world: SuiteWorld,
  id: string,
  today: CivilDate,
): Promise<string> {
  const now = atSuiteTime(today)
  const staff = await getStaffApplicationView(db, world.staff, id, now, signal)
  if (staff === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no staff view for the case')
  const portal = await getPortalApplicationView(db, world.applicant, id, signal, now)
  const nodes = await toGraphNodes(db, await loadGraphNodeRows(db, id), signal)
  const sections: PinSection[] = [
    { title: 'Clocks', rows: clockRows(staff.clocks) },
    { title: 'State', rows: stateRows(staff, portal.ok ? portal.value : null) },
    { title: 'Appeal graph', rows: nodes.length === 0 ? [['none']] : graphRows(nodes) },
    { title: 'Outcome by operation of law', rows: await firedRows(db, id), ordered: true },
  ]
  return renderPin(sections)
}
