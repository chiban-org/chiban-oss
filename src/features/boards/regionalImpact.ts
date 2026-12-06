import { and, eq, inArray } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { clocks, regionalImpactParties } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { flagIssuedListStale } from '@/features/abutters/staleList'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { boardOfApplication } from '@/features/boards/boardOf'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import {
  type Determination,
  recordRegionalImpactDetermination,
} from '@/features/building/regionalImpact'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { recomputeClockLength } from '@/features/clocks/recomputeForDetermination'
import { clockRuleIs } from '@/features/clocks/ruleKeyIs'
import {
  answerSatisfies,
  requireRegionalImpactDetermination,
} from '@/features/determinations/declared'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { packRoles } from '@/features/packs/roles'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export const REGIONAL_IMPACT_DETERMINED = 'regional_impact_determined'

export type BoardRegionalImpactError =
  | 'forbidden'
  | 'not_found'
  | 'not_board'
  | 'municipality_required'
  | 'unknown_municipality'
  | 'board_ref_required'
  | 'after_issuance'

async function recomputeDecisionClock(tx: Tx, applicationId: string, signal: AbortSignal) {
  const [running] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        clockRuleIs(packRoles().rules.planningDecision),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
  if (running === undefined) return
  await recomputeClockLength(tx, running, REGIONAL_IMPACT_DETERMINED, signal)
}

export async function recordBoardRegionalImpact(
  db: Db,
  actor: Actor,
  input: {
    applicationId: string
    determination: Determination
    municipalityKeys: string[]
    previousBoardRef?: string
  },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<void, BoardRegionalImpactError>> {
  signal.throwIfAborted()
  if (!(await hasCapability(db, actor.userId, 'regional_impact.determine', signal))) {
    return err('forbidden')
  }
  const keys = [...new Set(input.municipalityKeys)]
  const namesMunicipalities =
    answerSatisfies(requireRegionalImpactDetermination(), input.determination) === true
  if (namesMunicipalities && keys.length === 0) return err('municipality_required')
  return await transactionResult<void, BoardRegionalImpactError>(db, async (tx) => {
    await lockClosuresShared(tx)
    const app = await loadApplicationContext(tx, input.applicationId, signal)
    if (app === null) return err('not_found')
    if (boardOfApplication(app) === null) return err('not_board')
    const contacts = await getRegionalContacts(tx, signal)
    const known = new Set(contacts.municipalities.map((m) => m.key))
    if (namesMunicipalities && keys.some((k) => !known.has(k))) {
      return err('unknown_municipality')
    }
    const determinedOn = await townToday(tx, now, signal)
    const recorded = await recordRegionalImpactDetermination(
      tx,
      actor,
      {
        applicationId: input.applicationId,
        determination: input.determination,
        previousBoardRef: input.previousBoardRef,
        determinedOn,
      },
      signal,
    )
    if (!recorded.ok) return err(recorded.error)
    await tx
      .delete(regionalImpactParties)
      .where(eq(regionalImpactParties.applicationId, input.applicationId))
    if (namesMunicipalities) {
      await tx
        .insert(regionalImpactParties)
        .values(
          keys.map((municipalityKey) => ({ applicationId: input.applicationId, municipalityKey })),
        )
    }
    await recomputeDecisionClock(tx, input.applicationId, signal)
    await flagIssuedListStale(tx, input.applicationId, signal)
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'board.regional_impact.record',
        entityType: 'application',
        entityId: input.applicationId,
        after: { determination: input.determination, municipalityKeys: keys },
      },
      signal,
    )
    return ok(undefined)
  })
}
