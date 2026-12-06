import { AppError, ErrorIds } from '@/constants/errorIds'
import type { LarkhavenContext } from '@/features/demo/ky/larkhavenContext'
import { noonOf } from '@/features/demo/ky/larkhavenContext'
import { must } from '@/features/demo/seedPermitSupport'
import { deciderFor } from '@/features/lifecycle/panel/moveDecider'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export async function runLarkhavenMove(
  ctx: LarkhavenContext,
  applicationId: string,
  transitionKey: string,
  effectiveOn: CivilDate,
  payload: Record<string, unknown>,
): Promise<void> {
  const ref = { kind: 'application', id: applicationId } as const
  const row = await loadCaseRow(ctx.db, ref)
  if (row === null || row.lifecycleKey === null || row.lifecycleVersion === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, `No lifecycle on ${applicationId}`)
  }
  const transition = pinnedLifecycle(
    loadPack(),
    row.lifecycleKey,
    row.lifecycleVersion,
  ).transitions.find((t) => t.key === transitionKey)
  if (transition === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `No transition ${transitionKey}`)
  }
  const dateKey = STEP_TYPES[transition.action.type].dateKey
  const decidedBy = await deciderFor(ctx.db, ctx.cast.staff, transition)
  must(
    await ctx.db.transaction(
      async (tx) =>
        await runMove(
          tx,
          {
            case: ref,
            transitionKey,
            expectedRowVersion: row.rowVersion,
            payload: { [dateKey]: effectiveOn, ...payload },
            effectiveOn,
            decidedBy,
            recordedBy: ctx.cast.staff,
          },
          ctx.signal,
          noonOf(effectiveOn),
        ),
    ),
    transitionKey,
  )
}
