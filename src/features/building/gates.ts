import { and, desc, eq, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { clocks, codeEditionRecords, regionalImpactNotices } from '@/db/schema'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { clockRuleIs } from '@/features/clocks/ruleKeyIs'
import { satisfactionOf } from '@/features/determinations/answers'
import { regionalImpactDetermination } from '@/features/determinations/declared'
import {
  buildGateDefinition,
  type GateDefinition,
  type GateEvaluator,
  registerGate,
} from '@/features/gates/registry'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles, roleCitationSuffix } from '@/features/packs/roles'
import type { GateRule } from '@/features/packs/schema'
import { formatCivilDate } from '@/lib/formatDate'

function gateRule(key: string): GateRule {
  const rule = ruleByKey(loadPack(), key)
  if (rule.kind !== 'gate') {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'Not a gate rule', { key })
  }
  return rule
}

export function codeEditionMissingReason(): string {
  return `State building code edition not recorded${roleCitationSuffix('codeEditionGate')}.`
}

export function regionalDeterminationMissingReason(): string {
  return `Regional impact determination not recorded${roleCitationSuffix('regionalImpactGate')}.`
}

const codeEditionRecorded: GateEvaluator = async (tx, app) => {
  const [record] = await tx
    .select({ id: codeEditionRecords.applicationId })
    .from(codeEditionRecords)
    .where(eq(codeEditionRecords.applicationId, app.id))
  return record === undefined
    ? {
        status: 'blocked',
        reason: codeEditionMissingReason(),
      }
    : { status: 'pass' }
}

const regionalImpactCleared: GateEvaluator = async (tx, app, today) => {
  const satisfied = await satisfactionOf(tx, app.id, regionalImpactDetermination())
  if (satisfied === null) {
    return {
      status: 'unknown',
      reason: regionalDeterminationMissingReason(),
    }
  }
  if (!satisfied) return { status: 'pass' }
  const commission = await tx
    .select({ id: regionalImpactNotices.id })
    .from(regionalImpactNotices)
    .where(
      and(
        eq(regionalImpactNotices.applicationId, app.id),
        eq(regionalImpactNotices.recipientKind, 'regional_planning_commission'),
        eq(regionalImpactNotices.method, 'certified_mail'),
      ),
    )
    .limit(1)
  if (commission.length === 0) {
    return {
      status: 'blocked',
      reason: 'Regional planning commission not yet notified by certified mail.',
    }
  }
  const [clock] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(app.id),
        clockRuleIs(packRoles().rules.regionalImpactComment),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.createdAt))
    .limit(1)
  if (clock !== undefined && today <= requireDue(clock)) {
    return {
      status: 'blocked',
      reason: `Comment period open through ${formatCivilDate(requireDue(clock))}.`,
    }
  }
  return { status: 'pass' }
}

export function buildingGateDefinitions(): GateDefinition[] {
  const { rules } = packRoles()
  const gates: [string | null, GateEvaluator][] = [
    [rules.codeEditionGate, codeEditionRecorded],
    [rules.regionalImpactGate, regionalImpactCleared],
  ]
  return gates.flatMap(([key, evaluate]) => {
    if (key === null) return []
    return [buildGateDefinition(gateRule(key), evaluate)]
  })
}

for (const gate of buildingGateDefinitions()) registerGate(gate)
