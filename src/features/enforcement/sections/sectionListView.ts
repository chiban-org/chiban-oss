import { asc, desc } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { type TownSectionKind, type TownSectionRow, townSections } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { provisionKindEnforced } from '@/features/enforcement/provisionKindCutoff'
import { sectionKindsOffered } from '@/features/enforcement/sections/sectionKinds'
import {
  loadTownRefs,
  loadUsedRefs,
  stateCodeRefs,
} from '@/features/enforcement/sections/suggestionInputs'
import { notOnList, type TypedRef } from '@/features/enforcement/sections/suggestions'
import { loadPack } from '@/features/packs/loadPack'

export interface SectionListView {
  rows: TownSectionRow[]
  typedNotListed: TypedRef[]
  kinds: readonly TownSectionKind[]
}

export async function loadSectionListView(
  db: Db,
  actor: Actor,
  signal: AbortSignal,
): Promise<SectionListView | null> {
  if (!(await requireCapability(db, actor.userId, 'config.edit', signal)).ok) return null
  const rows = await db
    .select()
    .from(townSections)
    .orderBy(
      desc(townSections.active),
      asc(townSections.provisionKind),
      asc(townSections.reference),
    )
  const enforced = await provisionKindEnforced(db, 'building_code', signal)
  const kinds = sectionKindsOffered(enforced)
  const typedNotListed = notOnList({
    used: await loadUsedRefs(db, signal),
    town: await loadTownRefs(db, signal),
    conditions: [],
    stateCode: enforced ? stateCodeRefs(loadPack().codeEditions.map((e) => e.key)) : [],
  }).filter((ref) => kinds.includes(ref.kind))
  return { rows, typedNotListed, kinds }
}
