import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { openCase, setCaseStatus } from '@/features/enforcement/cases'
import {
  applyCureProcedure,
  recordCureReturnReceipt,
  sendCureNotice,
} from '@/features/enforcement/cureNotices'
import { placeDevelopmentHold } from '@/features/enforcement/developmentHolds'
import { recordFinding } from '@/features/enforcement/findings'
import type { PermitWorld } from '@/test/applicationFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const SENT_NOW = new Date('2027-03-02T15:00:00Z')
const LATER = new Date('2027-04-01T15:00:00Z')

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what}: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function heldShorelandCase(
  db: Db,
  world: PermitWorld,
): Promise<{ holdId: string; findingId: string }> {
  const opened = await openCase(
    db,
    world.staff,
    { locationText: '12 Loon Cove Road', parcelId: world.parcelId },
    signal,
  )
  const { caseId } = must(opened, 'open case')
  const status = { caseId, to: 'investigating' as const, expectedRowVersion: 1 }
  must(await setCaseStatus(db, world.staff, status, signal), 'investigate')
  const finding = {
    caseId,
    provisionKind: 'zoning_ordinance' as const,
    provisionRef: 'Shoreland Zoning Ordinance Section 15',
    facts: 'Trees were cut inside the shoreland strip.',
    inspectionDate: '2027-02-20',
  }
  const { findingId } = must(
    await recordFinding(db, world.staff, finding, signal, SENT_NOW),
    'finding',
  )
  const cure = { caseId, ruleKey: 'me.enf.cure' }
  must(await applyCureProcedure(db, world.staff, cure, signal), 'cure procedure')
  const notice = {
    caseId,
    findingIds: [findingId],
    owner: { name: 'Larkspur Family Trust', mailingAddress: '9 Fern Road, Vellmora' },
    occupant: 'none' as const,
    sentOn: d('2027-03-01'),
  }
  const store = (await makeTestStore()).store
  const { ids } = must(
    await sendCureNotice(db, store, world.staff, notice, signal, SENT_NOW),
    'cure notice',
  )
  const receipt = { cureNoticeId: ids[0] ?? '', receivedOn: d('2027-03-04') }
  must(await recordCureReturnReceipt(db, world.staff, receipt, signal, LATER), 'receipt')
  const placed = must(
    await placeDevelopmentHold(db, world.staff, { caseId, placedOn: d('2027-03-12') }, signal),
    'place hold',
  )
  return { holdId: placed.holdId, findingId }
}
