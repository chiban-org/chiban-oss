import { and, eq, inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { operationOfLawEffects } from '@/features/clocks/operationOfLawRule'
import { keysSatisfiedByDecision, keysSatisfiedByEvent } from '@/features/clocks/ruleEngine'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles, presentKeys } from '@/features/packs/roles'
import type { PackRule } from '@/features/packs/schema'
import type { ReservedEvent } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export function satisfiedByDecisionKeys(): string[] {
  const { rules } = loadPack()
  const operationOfLawKeys = rules
    .filter((rule) => operationOfLawEffects(rule)?.metByDecision === true)
    .map((rule) => rule.key)
  return [...new Set([...keysSatisfiedByDecision(rules), ...operationOfLawKeys])]
}

function withSatisfiedByDecision(keys: string[]): string[] {
  return [...new Set([...keys, ...satisfiedByDecisionKeys()])]
}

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
  return [
    ...new Set([...withSatisfiedByDecision(boardDecisionRoleKeys()), ...metByDecidedEventKeys()]),
  ]
}

export function decisionDeadlineKeys(): string[] {
  return [...new Set([...withSatisfiedByDecision(decisionRoleKeys()), ...metByDecidedEventKeys()])]
}

function ruleAtVersion(key: string, version: number): PackRule {
  const pack = loadPack()
  const exact = pack.rules.some((r) => r.key === key && r.version === version)
  return ruleByKey(pack, key, exact ? version : undefined)
}

function metByDeciding(roleKeys: ReadonlySet<string>, clock: OpenClock): boolean {
  const rule = ruleAtVersion(clock.ruleKey, clock.ruleVersion)
  const effects = operationOfLawEffects(rule)
  if (effects !== null && !effects.metByDecision) return false
  if (roleKeys.has(clock.ruleKey) || effects?.metByDecision === true) return true
  return rule.kind === 'clock' && rule.satisfiedByDecision === true
}

interface OpenClock {
  id: string
  ruleKey: string
  ruleVersion: number
}

async function markMetByDeciding(
  tx: Tx,
  input: { applicationId: string; roleKeys: string[]; onDate: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const roleKeys = new Set(input.roleKeys)
  const open = await tx
    .select({ id: clocks.id, ruleKey: clocks.ruleKey, ruleVersion: clocks.ruleVersion })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(input.applicationId),
        inArray(clocks.ruleKey, withSatisfiedByDecision(input.roleKeys)),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
  const met = open.filter((clock) => metByDeciding(roleKeys, clock)).map((clock) => clock.id)
  if (met.length === 0) return
  await tx.update(clocks).set({ status: 'met', metOn: input.onDate }).where(inArray(clocks.id, met))
}

export async function markDecisionClocksMet(
  tx: Tx,
  applicationId: string,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await markMetByDeciding(tx, { applicationId, roleKeys: decisionRoleKeys(), onDate }, signal)
}

export async function markBoardDecisionClocksMet(
  tx: Tx,
  applicationId: string,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  await markMetByDeciding(tx, { applicationId, roleKeys: boardDecisionRoleKeys(), onDate }, signal)
}
