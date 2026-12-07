import { and, eq, inArray, isNotNull, notInArray } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, slotBindings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema/lifecycle'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { TERMINAL_CATEGORIES } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { authoritySlots } from './declaredSlots'
import type { AuthorityBinding, AuthoritySlotsBody } from './slotSettings'

export function townSlotsNamedBy(lifecycle: Lifecycle): AuthoritySlot[] {
  const named = new Set(lifecycle.transitions.flatMap((t) => t.actors))
  return authoritySlots().filter((s) => s.boundBy === 'town' && named.has(s.key))
}

export async function caseAreaOf(db: DbOrTx, ref: CaseRef): Promise<string | null> {
  if (ref.kind !== 'application') return null
  const [row] = await db
    .select({ areaKey: applications.areaKey })
    .from(applications)
    .where(eq(applications.id, ref.id))
  return row?.areaKey ?? null
}

function bindingFor(
  body: AuthoritySlotsBody,
  slot: AuthoritySlot,
  area: string | null,
): AuthorityBinding | undefined {
  const wanted = slot.perArea === true ? area : null
  return body.bindings.find((b) => b.slot === slot.key && b.area === wanted)
}

export async function pinTownBindings(
  tx: Tx,
  ref: CaseRef,
  pin: { slots: readonly AuthoritySlot[]; body: AuthoritySlotsBody; on: CivilDate },
): Promise<void> {
  const area = await caseAreaOf(tx, ref)
  for (const slot of pin.slots) {
    const binding = bindingFor(pin.body, slot, area)
    if (binding === undefined) continue
    await tx.insert(slotBindings).values({
      slotKey: slot.key,
      areaKey: binding.area,
      caseKind: ref.kind,
      caseId: ref.id,
      source: 'town',
      boardId: binding.boardId,
      legalEffect: binding.legalEffect,
      bylaw: binding.bylaw,
      boundOn: pin.on,
    })
  }
}

async function pinnedSlotsOf(tx: Tx, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await tx
    .select({ caseId: slotBindings.caseId, slot: slotBindings.slotKey })
    .from(slotBindings)
    .where(and(eq(slotBindings.caseKind, 'application'), inArray(slotBindings.caseId, ids)))
  return new Set(rows.map((r) => `${r.caseId}|${r.slot}`))
}

export async function pinUnboundCases(
  tx: Tx,
  body: AuthoritySlotsBody,
  on: CivilDate,
): Promise<void> {
  const open = await tx
    .select({
      id: applications.id,
      lifecycleKey: applications.lifecycleKey,
      lifecycleVersion: applications.lifecycleVersion,
    })
    .from(applications)
    .where(
      and(
        isNotNull(applications.lifecycleKey),
        isNotNull(applications.receivedDate),
        notInArray(applications.stateCategory, [...TERMINAL_CATEGORIES]),
      ),
    )
  const pinned = await pinnedSlotsOf(
    tx,
    open.map((a) => a.id),
  )
  const pack = loadPack()
  for (const app of open) {
    if (app.lifecycleKey === null || app.lifecycleVersion === null) continue
    const lifecycle = pinnedLifecycle(pack, app.lifecycleKey, app.lifecycleVersion)
    const slots = townSlotsNamedBy(lifecycle).filter((s) => !pinned.has(`${app.id}|${s.key}`))
    if (slots.length === 0) continue
    await pinTownBindings(tx, { kind: 'application', id: app.id }, { slots, body, on })
  }
}
