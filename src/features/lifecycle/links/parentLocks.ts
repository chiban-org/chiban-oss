import type { DbOrTx, Tx } from '@/db/client'
import { type CaseRef, caseLabel } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { lockEmitTarget } from '@/features/lifecycle/runner/emitTargetLock'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { type CaseLinkRow, linksOf, parentLinkOf } from './caseLinks'

export async function parentLinkThrough(
  db: DbOrTx,
  child: CaseRef,
  linkKind: string,
): Promise<{ link: CaseLinkRow; parent: CaseRef } | null> {
  const link = (await linksOf(db, child))
    .filter(
      (l) =>
        l.linkKind === linkKind &&
        l.endedOn === null &&
        l.fromKind === child.kind &&
        l.fromId === child.id,
    )
    .at(-1)
  return link === undefined ? null : { link, parent: { kind: link.toKind, id: link.toId } }
}

async function emitTarget(tx: Tx, ref: CaseRef, link: unknown): Promise<CaseRef | null> {
  if (typeof link === 'string') {
    const open = (await linksOf(tx, ref)).filter((l) => l.linkKind === link && l.endedOn === null)
    const found = open.at(-1)
    if (found !== undefined) {
      const outward = found.fromKind === ref.kind && found.fromId === ref.id
      return outward
        ? { kind: found.toKind, id: found.toId }
        : { kind: found.fromKind, id: found.fromId }
    }
  }
  const parent = await parentLinkOf(tx, ref)
  return parent === null ? null : { kind: parent.toKind, id: parent.toId }
}

export async function transitionOnCase(
  db: DbOrTx,
  ref: CaseRef,
  transitionKey: string,
): Promise<LifecycleTransition | null> {
  const row = await loadCaseRow(db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) return null
  return transitionOf(
    pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion),
    transitionKey,
  )
}

const PARENT_MOVES: readonly string[] = ['move_parent', 'decide_parent', 'amend_parent_conditions']

interface ParentTarget {
  ref: CaseRef
  runs: LifecycleTransition | null
}

async function parentTargets(
  tx: Tx,
  ref: CaseRef,
  transition: LifecycleTransition,
): Promise<ParentTarget[]> {
  const targets: ParentTarget[] = []
  for (const effect of transition.effects ?? []) {
    if (PARENT_MOVES.includes(effect.type) && typeof effect.link === 'string') {
      const found = await parentLinkThrough(tx, ref, effect.link)
      if (found !== null) {
        const runs = await transitionOnCase(tx, found.parent, String(effect.transition))
        targets.push({ ref: found.parent, runs })
      }
    }
    if (effect.type === 'emit_on_parent') {
      const target = await emitTarget(tx, ref, effect.link)
      if (target !== null) targets.push({ ref: target, runs: null })
    }
  }
  return targets
}

async function lockAncestors(
  tx: Tx,
  ref: CaseRef,
  transition: LifecycleTransition,
  seen: Set<string>,
): Promise<void> {
  seen.add(caseLabel(ref))
  for (const target of await parentTargets(tx, ref, transition)) {
    if (seen.has(caseLabel(target.ref))) continue
    if (target.runs !== null) await lockAncestors(tx, target.ref, target.runs, seen)
    await lockEmitTarget(tx, target.ref)
  }
}

export async function lockParentFirst(
  tx: Tx,
  ref: CaseRef,
  transition: LifecycleTransition,
): Promise<void> {
  await lockAncestors(tx, ref, transition, new Set())
}
