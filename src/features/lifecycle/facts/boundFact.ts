import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { effectiveBindings } from '@/features/config/bindings'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { loadPack } from '@/features/packs/loadPack'
import type { FactCondition } from '@/features/packs/schema/factConditions'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { CaseFactContext } from './caseFacts'

export function boundHolds(
  ctx: CaseFactContext,
  when: Extract<FactCondition, { fact: 'bound' }>,
): boolean {
  return (ctx.bound ?? []).includes(when.rule)
}

async function appealedCaseOf(db: DbOrTx, ref: CaseRef): Promise<CaseRef | null> {
  const kinds = new Map((loadPack().linkKinds ?? []).map((k) => [k.key, k]))
  const current = (await linksOf(db, ref)).filter((l) => {
    const kind = kinds.get(l.linkKind)
    return (
      l.fromKind === ref.kind &&
      l.fromId === ref.id &&
      l.toKind === 'application' &&
      l.endedOn === null &&
      kind !== undefined &&
      kind.from === 'appeal' &&
      shapeOf(kind) === 'child'
    )
  })
  const link = current.at(-1)
  return link === undefined ? null : { kind: 'application', id: link.toId }
}

export async function boundRulesOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<readonly string[]> {
  const target = ref.kind === 'appeal' ? await appealedCaseOf(db, ref) : ref
  if (target === null || target.kind !== 'application') return []
  const app = await loadApplicationContext(db, target.id, signal)
  return app === null ? [] : effectiveBindings(app.typeBody, loadPack())
}
