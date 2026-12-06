import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema'
import { RESERVED_ACTORS } from '@/features/packs/schema/lifecycle'
import { boardShort, legislativeBoardShort } from '@/features/packs/vocabulary'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export function outcomeText(
  texts: Readonly<Record<string, string>> | undefined,
  outcome: string | null,
): string | null {
  if (texts === undefined) return null
  const entries = new Map(Object.entries(texts))
  return (outcome === null ? undefined : entries.get(outcome)) ?? entries.get('*') ?? null
}

function firstBoardActor(transition: LifecycleTransition): string | null {
  const roles = (loadPack().lifecycleRoles ?? []).map((r) => r.key)
  const reserved: readonly string[] = RESERVED_ACTORS
  return transition.actors.find((a) => !reserved.includes(a) && !roles.includes(a)) ?? null
}

export function fillMoveText(
  text: string,
  transition: LifecycleTransition,
  effectiveOn: CivilDate,
): string {
  const actor = firstBoardActor(transition)
  return text
    .replaceAll('{actor}', actor === null ? '' : boardShort(actor))
    .replaceAll('{legislativeBody}', legislativeBoardShort())
    .replaceAll('{on}', formatCivilDate(effectiveOn))
}

export function publicTextOf(
  transition: LifecycleTransition,
  outcome: string | null,
  effectiveOn: CivilDate,
): string | null {
  const text = outcomeText(transition.publicText, outcome)
  return text === null ? null : fillMoveText(text, transition, effectiveOn)
}
