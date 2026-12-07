import { civilDateSchema } from '@/features/packs/schema/rules'
import type { AuthoritySlot } from '@/features/packs/schema/slots'
import { type ActionFailure, refuseField } from '@/server/formInput'
import { err, ok, type Result } from '@/types/result'
import { authoritySlots } from './declaredSlots'
import type { AuthorityBinding, AuthoritySlotsBody } from './slotSettings'
import { areasServedBy } from './townIssues'

export interface AuthorityRow {
  slot: AuthoritySlot
  area: { key: string; label: string } | null
  name: string
}

export function authorityRows(): AuthorityRow[] {
  return authoritySlots()
    .filter((s) => s.boundBy === 'town')
    .flatMap((slot): AuthorityRow[] =>
      slot.perArea === true
        ? areasServedBy(slot).map((a) => ({
            slot,
            area: { key: a.key, label: a.label },
            name: `${slot.key}|${a.key}`,
          }))
        : [{ slot, area: null, name: `${slot.key}|` }],
    )
}

function text(values: Record<string, unknown>, key: string): string {
  const raw = values[key]
  return typeof raw === 'string' ? raw.trim() : ''
}

function bindingOf(
  values: Record<string, unknown>,
  row: AuthorityRow,
): Result<AuthorityBinding | null, ActionFailure> {
  const boardId = text(values, `${row.name}|board`)
  if (boardId === '') return ok(null)
  const adoptedOn = civilDateSchema.safeParse(text(values, `${row.name}|bylawAdoptedOn`))
  if (!adoptedOn.success) {
    return err(refuseField(`${row.name}|bylawAdoptedOn`, 'Enter the date the bylaw was adopted.'))
  }
  const effect = text(values, `${row.name}|effect`)
  return ok({
    slot: row.slot.key,
    area: row.area?.key ?? null,
    boardId,
    legalEffect: effect === '' ? null : effect,
    bylaw: { title: text(values, `${row.name}|bylawTitle`), adoptedOn: adoptedOn.data },
  })
}

export function authorityBodyOf(
  values: Record<string, unknown>,
): Result<AuthoritySlotsBody, ActionFailure> {
  const bindings: AuthorityBinding[] = []
  for (const row of authorityRows()) {
    const read = bindingOf(values, row)
    if (!read.ok) return read
    if (read.value !== null) bindings.push(read.value)
  }
  return ok({ key: 'default', bindings })
}
