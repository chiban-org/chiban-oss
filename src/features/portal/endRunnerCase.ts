import type { Db } from '@/db/client'
import type { ApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { type CaseTypeSettings, caseTypeSettings } from '@/features/lifecycle/runner/caseSwitches'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { STEP_TYPES } from '@/features/lifecycle/steps/registry'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { townToday } from '@/features/town/today'
import { err, ok, type Result } from '@/types/result'

export function isRunnerCase(app: ApplicationContext): boolean {
  return (
    app.lifecycleKey !== null && app.lifecycleVersion !== null && app.stateKey !== PRE_FILING_STATE
  )
}

function offeredTo(t: LifecycleTransition, settings: CaseTypeSettings): boolean {
  const target = typeof t.to === 'string' ? t.to : null
  return (
    (t.requiresSwitch === undefined || settings.switches[t.requiresSwitch] === true) &&
    target !== null &&
    !settings.optionalStatesOff.includes(target)
  )
}

export function applicantWithdrawal(
  app: ApplicationContext,
  settings: CaseTypeSettings,
): LifecycleTransition | null {
  if (!isRunnerCase(app)) return null
  const lifecycle = pinnedLifecycle(loadPack(), app.lifecycleKey ?? '', app.lifecycleVersion ?? 0)
  const closures = lifecycle.transitions.filter(
    (t) =>
      t.actors.includes('applicant') &&
      (typeof t.from === 'string' ? [t.from] : t.from).includes(app.stateKey) &&
      typeof t.to === 'string' &&
      stateOf(lifecycle, t.to).category === 'closed_other' &&
      offeredTo(t, settings),
  )
  return closures.find((t) => t.purpose === 'withdraw') ?? closures[0] ?? null
}

export async function withdrawRunnerCase(
  db: Db,
  actor: Actor,
  move: { app: ApplicationContext; expectedRowVersion: number; now: Date },
  signal: AbortSignal,
): Promise<Result<void, 'forbidden' | 'stale_version' | 'invalid_transition'>> {
  const { app, expectedRowVersion, now } = move
  const settings = await caseTypeSettings(db, { kind: 'application', id: app.id }, signal)
  const transition = applicantWithdrawal(app, settings)
  if (transition === null) return err('invalid_transition')
  const today = await townToday(db, now, signal)
  const moved = await db.transaction((tx) =>
    runMove(
      tx,
      {
        case: { kind: 'application', id: app.id },
        transitionKey: transition.key,
        expectedRowVersion,
        payload: { [STEP_TYPES[transition.action.type].dateKey]: today },
        effectiveOn: today,
        decidedBy: { kind: 'reserved', actor: 'applicant' },
        recordedBy: actor,
      },
      signal,
      now,
    ),
  )
  if (moved.ok) return ok(undefined)
  if (moved.error === 'forbidden' || moved.error === 'stale_version') return err(moved.error)
  return err('invalid_transition')
}
