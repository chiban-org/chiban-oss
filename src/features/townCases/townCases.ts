import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { townCases } from '@/db/schema'
import { nextNumber } from '@/features/applications/createApplication'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle } from '@/features/packs/schema'
import { townToday } from '@/features/town/today'
import { type CivilDate, civilYear } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export const TOWN_CASE_PREFIX = 'TC'

export interface OpenTownCaseInput {
  subject: string
  applicantName: string | null
  filedOn: CivilDate
  lifecycleKey: string
}

export function townLifecycles(pack: Pick<Pack, 'lifecycles'> = loadPack()): Lifecycle[] {
  const latest = new Map<string, Lifecycle>()
  for (const l of pack.lifecycles ?? []) {
    if (l.caseKind !== 'town_case') continue
    const seen = latest.get(l.key)
    if (seen === undefined || l.version > seen.version) latest.set(l.key, l)
  }
  return [...latest.values()]
}

export function townLifecycleLabel(lifecycle: Lifecycle): string {
  if (lifecycle.label !== undefined) return lifecycle.label
  const first = lifecycle.transitions.find((t) =>
    typeof t.from === 'string' ? t.from === lifecycle.initial : t.from.includes(lifecycle.initial),
  )
  return first?.label ?? lifecycle.key
}

export async function openTownCase(
  db: Db,
  actor: Actor,
  input: OpenTownCaseInput,
  signal: AbortSignal,
): Promise<Result<{ townCaseId: string }, 'forbidden' | 'unknown_lifecycle'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return allowed
  const lifecycle = townLifecycles().find((l) => l.key === input.lifecycleKey)
  if (lifecycle === undefined) return err('unknown_lifecycle')
  const now = new Date()
  return await db.transaction(async (tx) => {
    await lockClosuresShared(tx)
    const year = civilYear(await townToday(tx, now, signal))
    const [made] = await tx
      .insert(townCases)
      .values({
        number: await nextNumber(tx, TOWN_CASE_PREFIX, year),
        subject: input.subject,
        applicantName: input.applicantName,
        filedOn: input.filedOn,
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
        state: PRE_FILING_STATE,
        stateCategory: 'intake',
        createdBy: actor.userId,
      })
      .returning({ id: townCases.id, number: townCases.number })
    const ref: CaseRef = { kind: 'town_case', id: made?.id ?? '' }
    const opened = await openCase(
      tx,
      actor,
      { case: ref, onDate: input.filedOn, expectedRowVersion: 0 },
      signal,
      now,
    )
    if (!opened.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, 'The town case could not be opened', {
        townCaseId: ref.id,
        error: opened.error,
      })
    }
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'town_case.open',
        entityType: 'town_case',
        entityId: ref.id,
        after: { number: made?.number, lifecycleKey: lifecycle.key, filedOn: input.filedOn },
      },
      signal,
    )
    return ok({ townCaseId: ref.id })
  })
}
