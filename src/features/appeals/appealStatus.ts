import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { appeals } from '@/db/schema'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import type { DeciderRef } from '@/features/lifecycle/runner/types'
import type { StepTypeKey } from '@/features/lifecycle/steps/params'
import { caseTransitionsFor } from '@/features/lifecycle/store/transitions'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'

export interface AppealStatus {
  filedOn: CivilDate
  appellantName: string
  routeKey: string
  resolvedOn: CivilDate | null
  outcome: string | null
  resolvedBy: DeciderRef | null
}

const RESOLVING_PURPOSES: readonly string[] = ['uphold', 'overturn', 'withdraw']
const DECIDING_STEPS: readonly StepTypeKey[] = ['body_vote', 'court_ruling']

export async function appealStatusOf(db: DbOrTx, appealId: string): Promise<AppealStatus> {
  const [row] = await db.select().from(appeals).where(eq(appeals.id, appealId))
  if (row?.lifecycleKey == null || row.lifecycleVersion === null || row.routeKey === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This appeal has no lifecycle', { appealId })
  }
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const purposeOf = (key: string) => lifecycle.transitions.find((t) => t.key === key)?.purpose
  const live = (await caseTransitionsFor(db, { kind: 'appeal', id: appealId })).filter(
    (m) => m.supersededAt === null,
  )
  const resolution =
    live.filter((m) => RESOLVING_PURPOSES.includes(purposeOf(m.transitionKey) ?? '')).at(-1) ??
    live.filter((m) => DECIDING_STEPS.includes(m.stepType as StepTypeKey)).at(-1)
  return {
    filedOn: row.filedOn as CivilDate,
    appellantName: row.appellantName ?? '',
    routeKey: row.routeKey,
    resolvedOn: (resolution?.effectiveOn as CivilDate | undefined) ?? null,
    outcome: resolution?.outcome ?? null,
    resolvedBy: (resolution?.decidedBy as DeciderRef | undefined) ?? null,
  }
}
