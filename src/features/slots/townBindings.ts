import { and, eq, inArray, isNotNull, ne, notInArray } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, slotBindings } from '@/db/schema'
import { type CaseKind, type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { caseTableOf, hasCaseTable } from '@/features/lifecycle/store/caseRow'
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

interface OpenCase {
  ref: CaseRef
  lifecycleKey: string
  lifecycleVersion: number
}

interface OpenRow {
  id: string
  lifecycleKey: string | null
  lifecycleVersion: number | null
}

function slotCaseKinds(): Set<CaseKind> {
  return new Set(
    (loadPack().lifecycles ?? [])
      .filter((l) => townSlotsNamedBy(l).length > 0)
      .map((l) => l.caseKind),
  )
}

function openCasesFrom(kind: CaseKind, rows: OpenRow[]): OpenCase[] {
  return rows.flatMap((r) =>
    r.lifecycleKey === null || r.lifecycleVersion === null
      ? []
      : [
          {
            ref: { kind, id: r.id },
            lifecycleKey: r.lifecycleKey,
            lifecycleVersion: r.lifecycleVersion,
          },
        ],
  )
}

async function openCasesOf(tx: Tx, kind: CaseKind): Promise<OpenCase[]> {
  if (kind === 'application') {
    const rows = await tx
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
    return openCasesFrom(kind, rows)
  }
  if (!hasCaseTable(kind)) return []
  const table = caseTableOf(kind)
  const rows = await tx
    .select({
      id: table.id,
      lifecycleKey: table.lifecycleKey,
      lifecycleVersion: table.lifecycleVersion,
    })
    .from(table)
    .where(
      and(
        isNotNull(table.lifecycleKey),
        ne(table.state, PRE_FILING_STATE),
        notInArray(table.stateCategory, [...TERMINAL_CATEGORIES]),
      ),
    )
  return openCasesFrom(kind, rows)
}

async function pinnedSlotsOf(tx: Tx, kind: CaseKind, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set()
  const rows = await tx
    .select({ caseId: slotBindings.caseId, slot: slotBindings.slotKey })
    .from(slotBindings)
    .where(and(eq(slotBindings.caseKind, kind), inArray(slotBindings.caseId, ids)))
  return new Set(rows.map((r) => `${r.caseId}|${r.slot}`))
}

export async function pinUnboundCases(
  tx: Tx,
  body: AuthoritySlotsBody,
  on: CivilDate,
): Promise<void> {
  const pack = loadPack()
  for (const kind of slotCaseKinds()) {
    const open = await openCasesOf(tx, kind)
    const pinned = await pinnedSlotsOf(
      tx,
      kind,
      open.map((c) => c.ref.id),
    )
    for (const c of open) {
      const lifecycle = pinnedLifecycle(pack, c.lifecycleKey, c.lifecycleVersion)
      const slots = townSlotsNamedBy(lifecycle).filter((s) => !pinned.has(`${c.ref.id}|${s.key}`))
      if (slots.length === 0) continue
      await pinTownBindings(tx, c.ref, { slots, body, on })
    }
  }
}
