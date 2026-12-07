import { and, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { keysSatisfiedByEvent } from '@/features/clocks/ruleEngine'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles, presentKeys } from '@/features/packs/roles'
import type { ReservedEvent } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

function boardDecisionRoleKeys(): string[] {
  const { rules } = packRoles()
  return presentKeys([rules.planningDecision, rules.appealsDecision])
}

function decisionRoleKeys(): string[] {
  return presentKeys([packRoles().rules.buildingPermitDecision, ...boardDecisionRoleKeys()])
}

function metByDecidedEventKeys(): string[] {
  const decided: ReservedEvent = 'decided'
  return keysSatisfiedByEvent(loadPack().rules, decided)
}

export function boardDecisionDeadlineKeys(): string[] {
  return [...new Set([...boardDecisionRoleKeys(), ...metByDecidedEventKeys()])]
}

export function decisionDeadlineKeys(): string[] {
  return [...new Set([...decisionRoleKeys(), ...metByDecidedEventKeys()])]
}

async function markMetByDeciding(
  tx: Tx,
  input: { applicationId: string; roleKeys: string[]; onDate: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const open = await tx
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(input.applicationId),
        inArray(clocks.ruleKey, input.roleKeys),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
  const met = open.map((clock) => clock.id)
  if (met.length === 0) return
  await tx.update(clocks).set({ status: 'met', metOn: input.onDate }).where(inArray(clocks.id, met))
}

export async function markBoardDecisionClocksMet(
  tx: Tx,
  applicationId: string,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await markMetByDeciding(tx, { applicationId, roleKeys: boardDecisionRoleKeys(), onDate }, signal)
}
