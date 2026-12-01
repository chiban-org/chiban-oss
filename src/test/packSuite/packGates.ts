import { LIST_ISSUED_GATE_KEY, listFreshGateDefinitions } from '@/features/abutters/freshnessGate'
import { suspensionGateDefinitions } from '@/features/appeals/suspension'
import { regionalGateDefinitions } from '@/features/boards/regionalGate'
import { buildingGateDefinitions } from '@/features/building/gates'
import { varianceGateDefinitions } from '@/features/decisions/recordingGate'
import '@/features/gates/registerAll'
import { type GateDefinition, registeredGates } from '@/features/gates/registry'
import { activePack, withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'

function packGateDefinitions(): GateDefinition[] {
  return [
    ...buildingGateDefinitions(),
    ...varianceGateDefinitions(),
    ...regionalGateDefinitions(),
    ...suspensionGateDefinitions(),
    ...listFreshGateDefinitions(),
  ]
}

function gateLine(key: string, citation: GateDefinition['citation']): string {
  return `${key} | ${citation?.label ?? 'none'}`
}

export function packGateLines(selected: StatePack): {
  expected: string[]
  registered: string[]
} {
  const packDependent = new Set([
    LIST_ISSUED_GATE_KEY,
    ...[...SUITE_PACKS.map((suite) => suite.pack), selected].flatMap((pack) =>
      withPackForTest(pack, packGateDefinitions).map((gate) => gate.key),
    ),
  ])
  const expected = withPackForTest(selected, () => [
    ...packGateDefinitions().map((gate) => gateLine(gate.key, gate.citation)),
    gateLine(LIST_ISSUED_GATE_KEY, activePack().labels.citations.abutterListIssued),
  ])
  const registered = registeredGates()
    .filter((gate) => packDependent.has(gate.key))
    .map((gate) => gateLine(gate.key, gate.citation))
  return { expected: expected.sort(), registered: registered.sort() }
}
