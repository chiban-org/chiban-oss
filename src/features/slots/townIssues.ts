import { inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { boards } from '@/db/schema'
import type { ConfigIssue } from '@/features/config/kinds'
import { loadPack } from '@/features/packs/loadPack'
import type { AreaKind } from '@/features/packs/schema/areas'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { authoritySlots } from './declaredSlots'
import type { AuthorityBinding, AuthoritySlotsBody } from './slotSettings'

interface BoardFacts {
  kind: string
  name: string
  archived: boolean
}

const issue = (message: string): ConfigIssue => ({ path: 'bindings', message })

export function areasServedBy(slot: AuthoritySlot): AreaKind[] {
  const areas = loadPack().areaKinds ?? []
  const listed = areas.filter((a) => a.slots?.includes(slot.key) === true)
  return listed.length > 0 ? listed : areas
}

function areaIssue(b: AuthorityBinding, slot: AuthoritySlot): string | null {
  if (slot.perArea !== true) {
    return b.area === null ? null : `${slot.label} is not set per area.`
  }
  if (b.area === null) return `Choose the area ${slot.label} serves.`
  return areasServedBy(slot).some((a) => a.key === b.area)
    ? null
    : `${slot.label} does not serve ${b.area}.`
}

function effectIssue(b: AuthorityBinding, slot: AuthoritySlot): string | null {
  const effects = slot.legalEffects ?? []
  if (b.legalEffect === null) {
    return effects.length === 0 ? null : `Choose the legal effect of ${slot.label}.`
  }
  return effects.some((e) => e.key === b.legalEffect)
    ? null
    : `${slot.label} has no legal effect ${b.legalEffect}.`
}

function bindingIssue(b: AuthorityBinding, board: BoardFacts | undefined): string | null {
  const slot = authoritySlots().find((s) => s.key === b.slot)
  if (slot === undefined) return `${b.slot} is not a deciding authority of this state.`
  if (slot.boundBy !== 'town') return `${slot.label} is chosen on each case, not by the town.`
  if (board === undefined || board.archived) {
    return `${slot.label} names a board the town does not have.`
  }
  if (!slot.boardTypes.includes(board.kind)) {
    return `The ${board.name} cannot fill ${slot.label}.`
  }
  if (b.bylaw.title.trim() === '') return `Enter the bylaw that names the board for ${slot.label}.`
  return areaIssue(b, slot) ?? effectIssue(b, slot)
}

function duplicateIssues(body: AuthoritySlotsBody): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const b of body.bindings) {
    const at = `${b.slot}|${b.area ?? ''}`
    const label = authoritySlots().find((s) => s.key === b.slot)?.label ?? b.slot
    if (seen.has(at)) out.push(`${label} has more than one board.`)
    seen.add(at)
  }
  return out
}

function unboundIssues(body: AuthoritySlotsBody): string[] {
  const bound = (slot: string, area: string | null) =>
    body.bindings.some((b) => b.slot === slot && b.area === area)
  return authoritySlots()
    .filter((s) => s.boundBy === 'town')
    .flatMap((s) =>
      s.perArea === true
        ? areasServedBy(s)
            .filter((a) => !bound(s.key, a.key))
            .map((a) => `${s.label} has no board for ${a.label}.`)
        : bound(s.key, null)
          ? []
          : [`${s.label} has no board.`],
    )
}

async function boardsOf(tx: Tx, body: AuthoritySlotsBody): Promise<Map<string, BoardFacts>> {
  const ids = [...new Set(body.bindings.map((b) => b.boardId))]
  if (ids.length === 0) return new Map()
  const rows = await tx.select().from(boards).where(inArray(boards.id, ids))
  return new Map(
    rows.map((r) => [r.id, { kind: r.kind, name: r.name, archived: r.archivedAt !== null }]),
  )
}

export async function authorityIssues(tx: Tx, body: AuthoritySlotsBody): Promise<ConfigIssue[]> {
  const known = await boardsOf(tx, body)
  const each = body.bindings
    .map((b) => bindingIssue(b, known.get(b.boardId)))
    .filter((m): m is string => m !== null)
  const shaped = [...each, ...duplicateIssues(body)]
  return (shaped.length > 0 ? shaped : unboundIssues(body)).map(issue)
}
