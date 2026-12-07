import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { boards } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'
import { bindingInForce, currentBinding, type SlotBindingRow } from './caseBindings'
import { authoritySlotOf } from './declaredSlots'

export interface SlotDeciderChoice {
  kind: 'slot'
  bindingId: string
  name: string
}

async function holderName(db: DbOrTx, binding: SlotBindingRow): Promise<string> {
  if (binding.party !== null) return binding.party.name
  if (binding.boardId === null) return ''
  const [board] = await db
    .select({ name: boards.name })
    .from(boards)
    .where(eq(boards.id, binding.boardId))
  return board?.name ?? ''
}

export async function slotChoicesFor(
  db: DbOrTx,
  ref: CaseRef,
  transition: LifecycleTransition,
  decidedOn: CivilDate | null,
): Promise<SlotDeciderChoice[]> {
  const out: SlotDeciderChoice[] = []
  for (const actor of transition.actors) {
    const slot = authoritySlotOf(actor)
    if (slot === undefined) continue
    const binding =
      decidedOn === null
        ? await currentBinding(db, ref, actor)
        : await bindingInForce(db, ref, actor, decidedOn)
    if (binding === null) continue
    out.push({
      kind: 'slot',
      bindingId: binding.id,
      name: `${slot.label}: ${await holderName(db, binding)}`,
    })
  }
  return out
}

export function slotChoiceValue(bindingId: string): string {
  return `slot:${bindingId}`
}

export function slotBindingIdOf(value: string): string | null {
  return value.startsWith('slot:') ? value.slice('slot:'.length) : null
}
