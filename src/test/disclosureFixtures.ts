import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { moveEnforcementCase, openEnforcementCase } from '@/features/enforcement/cases'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_DISCLOSURE_PACK } from '@/test/packs/xx/disclosure'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

export async function openDisclosureCase(
  db: Db,
  openedOn: string,
  pack: StatePack = XX_DISCLOSURE_PACK,
): Promise<CaseRef> {
  setActivePackForTest(pack)
  const { staff } = await setupEnforcementWorld(db)
  const opened = await openEnforcementCase(
    db,
    staff,
    { locationText: '3 Disclosure Way' },
    signal,
    at(openedOn),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'disclosure case not opened')
  const moved = await moveEnforcementCase(
    db,
    staff,
    { caseId: opened.value.caseId, purpose: 'investigate', expectedRowVersion: 1 },
    signal,
    at(openedOn),
  )
  if (!moved.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'disclosure case not investigated')
  return { kind: 'enforcement_case', id: opened.value.caseId }
}

export async function moveDisclosureCase(
  db: Db,
  ref: CaseRef,
  move: { transitionKey: string; day: string; expectedRowVersion: number; recordedOn?: string },
) {
  const { transitionKey, day, expectedRowVersion } = move
  const staff = await staffActor(db, 'staff')
  return await db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey,
        expectedRowVersion,
        payload: { acted_on: day },
        effectiveOn: day as CivilDate,
        decidedBy: { kind: 'person', userId: staff.userId },
        recordedBy: staff,
      },
      signal,
      at(move.recordedOn ?? day),
    ),
  )
}
