import type { DbOrTx } from '@/db/client'
import { openForCase, openState } from '@/features/citations/optionCutoff'
import { provisionKindOpen } from '@/features/localOptions/evaluate'
import { loadPack } from '@/features/packs/loadPack'
import type { GateableProvisionKind } from '@/features/packs/schema'

function kindOpen(kind: GateableProvisionKind) {
  const decl = loadPack().localOptions
  return (values: Parameters<typeof provisionKindOpen>[1]) => provisionKindOpen(kind, values, decl)
}

export async function provisionKindOpenFor(
  db: DbOrTx,
  kind: GateableProvisionKind,
  caseCreatedAt: Date,
  signal: AbortSignal,
): Promise<boolean> {
  return openForCase(await openState(db, kindOpen(kind), signal), caseCreatedAt)
}

export async function provisionKindEnforced(
  db: DbOrTx,
  kind: GateableProvisionKind,
  signal: AbortSignal,
): Promise<boolean> {
  return (await openState(db, kindOpen(kind), signal)).kind === 'open'
}
