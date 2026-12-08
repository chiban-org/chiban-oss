import type { DbOrTx } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { offersOutcome } from '@/features/lifecycle/runner/resolvePurpose'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import { loadPack } from '@/features/packs/loadPack'
import { bindingInForce, currentBinding } from '@/features/slots/caseBindings'
import { authoritySlotOf } from '@/features/slots/declaredSlots'
import type { CivilDate } from '@/types/civilDate'

function decidingSlots(app: ApplicationContext, outcome?: string): Set<string> {
  if (app.lifecycleKey === null || app.lifecycleVersion === null) return new Set()
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey, app.lifecycleVersion)
  return new Set(
    lifecycle.transitions
      .filter(
        (t) =>
          t.purpose === 'decide' &&
          [t.from].flat().includes(app.state) &&
          (outcome === undefined || offersOutcome(t, outcome)),
      )
      .flatMap((t) => t.actors.filter((a) => authoritySlotOf(a) !== undefined)),
  )
}

export async function boardHoldsDecidingSlot(
  db: DbOrTx,
  app: ApplicationContext,
  boardId: string,
  votedOn: CivilDate,
): Promise<boolean> {
  const ref = { kind: 'application', id: app.id } as const
  for (const slot of decidingSlots(app)) {
    if ((await bindingInForce(db, ref, slot, votedOn))?.boardId === boardId) return true
  }
  return false
}

export async function decidingSlotBoardId(
  db: DbOrTx,
  app: ApplicationContext,
): Promise<string | null> {
  const ref = { kind: 'application', id: app.id } as const
  for (const slot of decidingSlots(app)) {
    const boardId = (await currentBinding(db, ref, slot))?.boardId
    if (boardId !== null && boardId !== undefined) return boardId
  }
  return null
}

export async function meetingDecider(
  db: DbOrTx,
  app: ApplicationContext,
  boardId: string | null,
  vote: { votedOn: CivilDate; outcome: string },
): Promise<DeciderRef | undefined> {
  if (boardId === null) return undefined
  const ref = { kind: 'application', id: app.id } as const
  for (const slot of decidingSlots(app, vote.outcome)) {
    const binding = await bindingInForce(db, ref, slot, vote.votedOn)
    if (binding !== null && binding.boardId === boardId) {
      return { kind: 'slot', slot, bindingId: binding.id }
    }
  }
  return { kind: 'body', boardId }
}
