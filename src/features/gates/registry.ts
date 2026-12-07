import type { Tx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { loadPack } from '@/features/packs/loadPack'
import type { GateRule } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { conditionGateDefinitions } from './conditionGates'

export type GateOutcome =
  | { status: 'pass'; notApplicable?: true }
  | { status: 'blocked'; reason: string }
  | { status: 'unknown'; reason: string }

export interface GateDefinition {
  key: string
  label?: string
  citation?: { label: string; url: string | null }
  kind: 'administrative' | 'statutory'
  appliesTo: StateCategory[]
  boundBy: string | null
  relevantTo?: (app: ApplicationContext) => boolean
  evaluate(
    tx: Tx,
    app: ApplicationContext,
    today: CivilDate,
    signal: AbortSignal,
  ): Promise<GateOutcome>
}

export type GateEvaluator = GateDefinition['evaluate']

export function buildGateDefinition(rule: GateRule, evaluate: GateEvaluator): GateDefinition {
  return {
    key: rule.key,
    label: rule.label,
    citation: rule.citation,
    kind: rule.gateKind,
    appliesTo: [...rule.appliesTo],
    boundBy: rule.key,
    evaluate,
    ...(rule.appliesWhen === undefined
      ? {}
      : {
          relevantTo: (app: ApplicationContext) =>
            conditionHolds(
              rule.appliesWhen as NonNullable<GateRule['appliesWhen']>,
              optionSnapshotOf(app),
              loadPack().localOptions,
            ),
        }),
  }
}

const registry = new Map<string, GateDefinition>()

export function registerGate(definition: GateDefinition): void {
  registry.set(definition.key, definition)
}

export function registeredGates(): GateDefinition[] {
  const byCondition = conditionGateDefinitions()
  const keys = new Set(byCondition.map((g) => g.key))
  return [...[...registry.values()].filter((g) => !keys.has(g.key)), ...byCondition]
}

export function gateByKey(key: string): GateDefinition | undefined {
  return conditionGateDefinitions().find((g) => g.key === key) ?? registry.get(key)
}
