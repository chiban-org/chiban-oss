import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db, DbOrTx, Tx } from '@/db/client'
import { clockAdjustments, clocks, remediationTasks, ruleTransitionsApplied } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { type AnyActor, actorLabel, toAuditActor } from '@/features/audit/actorRef'
import { writeAudit } from '@/features/audit/writeAudit'
import { hasCapability } from '@/features/authz/capabilities'
import { dueOf } from '@/features/clocks/clockDue'
import { clockApplicationId } from '@/features/clocks/clockOwner'
import { factsWithDeterminations } from '@/features/clocks/derivedFacts'
import { replacementStart } from '@/features/clocks/replacementStart'
import { computeRuleDue } from '@/features/clocks/ruleEngine'
import { createClock, resolveClockLength } from '@/features/clocks/startClocks'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { hasNoCountedLength } from '@/features/clocks/undatedClock'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface RuleTransition {
  id: string
  ruleKey: string
  fromVersion: number
  toVersion: number
  policy: 'keep_old' | 'switch'
  reason: string
  remediation?: (app: ApplicationContext) => { kind: string; description: string }[]
}

export interface TransitionPreviewRow {
  applicationId: string
  clockId: string
  oldDue: CivilDate | null
  newDue: CivilDate | null
  remediation: string[]
}

type ClockRow = typeof clocks.$inferSelect

async function affectedClocks(db: DbOrTx, t: RuleTransition): Promise<ClockRow[]> {
  return await db
    .select()
    .from(clocks)
    .where(
      and(
        eq(clocks.ruleKey, t.ruleKey),
        eq(clocks.ruleVersion, t.fromVersion),
        eq(clocks.status, 'running'),
      ),
    )
}

function clockRuleOf(pack: Pack, key: string, version: number): ClockRule {
  const rule = ruleByKey(pack, key, version)
  if (rule.kind !== 'clock')
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, `${key} is not a clock rule`)
  return rule
}

async function recomputedDue(
  tx: DbOrTx,
  clock: ClockRow,
  rule: ClockRule,
  facts: ApplicationContext['facts'],
  pack: Pack,
  calendar: TownCalendar,
  signal: AbortSignal,
): Promise<CivilDate> {
  const { factContext } = await replacementStart(tx, clock, signal)
  const length = await resolveClockLength(tx, rule, facts, pack, signal, factContext)
  return computeRuleDue(
    rule,
    { unit: length.unit, value: length.value },
    clock.startDate as CivilDate,
    calendar,
  ).due
}

export async function previewRuleTransition(
  db: Db,
  t: RuleTransition,
  _today: CivilDate,
  signal: AbortSignal,
  pack: Pack = loadPack(),
): Promise<{ affected: TransitionPreviewRow[] }> {
  signal.throwIfAborted()
  const toRule = clockRuleOf(pack, t.ruleKey, t.toVersion)
  const affected: TransitionPreviewRow[] = []
  const calendar = await loadTownCalendar(db, signal)
  for (const clock of await affectedClocks(db, t)) {
    const app = await loadApplicationContext(db, clockApplicationId(clock), signal)
    if (app === null) continue
    affected.push({
      applicationId: clockApplicationId(clock),
      clockId: clock.id,
      oldDue: dueOf(clock),
      newDue:
        t.policy === 'switch' && !hasNoCountedLength(toRule)
          ? await recomputedDue(
              db,
              clock,
              toRule,
              await factsWithDeterminations(db, app.id, app.facts),
              pack,
              calendar,
              signal,
            )
          : null,
      remediation: (t.remediation?.(app) ?? []).map((r) => r.description),
    })
  }
  return { affected }
}

export async function applyRuleTransition(
  db: Db,
  actor: AnyActor,
  t: RuleTransition,
  signal: AbortSignal,
  pack: Pack = loadPack(),
): Promise<Result<{ affected: number }, 'already_applied' | 'forbidden'>> {
  signal.throwIfAborted()
  if (actor.kind !== 'system' && !(await hasCapability(db, actor.userId, 'config.edit', signal))) {
    return err('forbidden')
  }
  const toRule = clockRuleOf(pack, t.ruleKey, t.toVersion)
  return await transactionResult<{ affected: number }, 'already_applied' | 'forbidden'>(
    db,
    async (tx) => {
      await lockClosuresShared(tx)
      const claimed = await tx
        .insert(ruleTransitionsApplied)
        .values({ id: t.id, appliedBy: actorLabel(actor), affected: 0 })
        .onConflictDoNothing()
        .returning({ id: ruleTransitionsApplied.id })
      if (claimed.length === 0) return err('already_applied')
      const targets = await affectedClocks(tx, t)
      const calendar = await loadTownCalendar(tx, signal)
      for (const clock of targets) {
        const app = await loadApplicationContext(tx, clockApplicationId(clock), signal)
        if (app === null) continue
        if (t.policy === 'switch') {
          await switchClock(tx, t, clock, toRule, app, { pack, calendar }, signal)
        }
        const declared = t.remediation?.(app) ?? []
        if (declared.length > 0) {
          await tx
            .insert(remediationTasks)
            .values(declared.map((r) => ({ applicationId: app.id, ...r, transitionId: t.id })))
        }
      }
      await tx
        .update(ruleTransitionsApplied)
        .set({ affected: targets.length })
        .where(eq(ruleTransitionsApplied.id, t.id))
      await writeAudit(
        tx,
        {
          actor: toAuditActor(actor),
          action: 'rules.transition.apply',
          entityType: 'rule_transition',
          entityId: t.id,
          after: { policy: t.policy, reason: t.reason, affected: targets.length },
        },
        signal,
      )
      return ok({ affected: targets.length })
    },
  )
}

async function switchClock(
  tx: Tx,
  t: RuleTransition,
  clock: ClockRow,
  toRule: ClockRule,
  app: ApplicationContext,
  scope: { pack: Pack; calendar: TownCalendar },
  signal: AbortSignal,
): Promise<void> {
  const freshId = await createClock(
    tx,
    {
      owner: { kind: 'application', id: clockApplicationId(clock) },
      rule: toRule,
      facts: await factsWithDeterminations(tx, app.id, app.facts),
      event: clock.startEvent,
      onDate: clock.startDate as CivilDate,
      pack: scope.pack,
      townCalendar: scope.calendar,
      ...(await replacementStart(tx, clock, signal)),
    },
    signal,
  )
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededBy: freshId, supersededReason: `rule_change:${t.id}` })
    .where(eq(clocks.id, clock.id))
  const adjustments = await tx
    .select({ id: clockAdjustments.id })
    .from(clockAdjustments)
    .where(eq(clockAdjustments.clockId, clock.id))
  if (adjustments.length > 0) {
    await tx.insert(remediationTasks).values(
      adjustments.map(() => ({
        applicationId: clockApplicationId(clock),
        kind: 'review_adjustment',
        description: 'Review adjustment after rule change',
        transitionId: t.id,
      })),
    )
  }
}
