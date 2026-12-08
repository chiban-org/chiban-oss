import type { Db } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { insertFixtureCase } from '@/test/lifecycleKindFixtures'
import {
  XX_DISCLOSURE_CASE_KEY,
  XX_DISCLOSURE_CASE_LIFECYCLE,
  XX_DISCLOSURE_PACK,
} from '@/test/packs/xx/disclosure'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (day: string) => new Date(`${day}T16:00:00Z`)

export async function openDisclosureCase(
  db: Db,
  openedOn: string,
  pack: StatePack = XX_DISCLOSURE_PACK,
): Promise<CaseRef> {
  const staff = await staffActor(db, 'staff')
  setActivePackForTest({
    ...pack,
    manifest: {
      ...pack.manifest,
      lifecycles: (pack.manifest.lifecycles ?? []).filter((l) => l.key !== XX_DISCLOSURE_CASE_KEY),
    },
  })
  const ref = await insertFixtureCase(db, XX_DISCLOSURE_CASE_LIFECYCLE)
  await db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: openedOn as CivilDate, expectedRowVersion: 1 },
      signal,
      at(openedOn),
    ),
  )
  return ref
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
