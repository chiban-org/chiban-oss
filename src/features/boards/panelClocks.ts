import { and, eq, inArray } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications, clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { clockOffersRequest } from '@/features/clocks/operationOfLawRule'
import { clockRuleIs } from '@/features/clocks/ruleKeyIs'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { offersRequestMove } from '@/features/lifecycle/readers/byLawClocks'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'

export interface BoardPanelClocks {
  decisionOpen: boolean
  exerciseDue: string | null
}

export async function boardPanelClocks(db: Db, applicationId: string): Promise<BoardPanelClocks> {
  const { rules } = packRoles()
  const [application] = await db
    .select({
      state: applications.state,
      stateCategory: applications.stateCategory,
      lifecycleKey: applications.lifecycleKey,
      lifecycleVersion: applications.lifecycleVersion,
    })
    .from(applications)
    .where(eq(applications.id, applicationId))
  const open = await db
    .select({ ruleKey: clocks.ruleKey, ruleVersion: clocks.ruleVersion })
    .from(clocks)
    .where(and(clocksOfApplication(applicationId), inArray(clocks.status, ['running', 'overdue'])))
  const [exercise] = await db
    .select({ currentDue: clocks.currentDue })
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        clockRuleIs(rules.appealsExercise),
        eq(clocks.status, 'running'),
      ),
    )
  const pinned =
    application?.lifecycleKey != null && application.lifecycleVersion !== null
      ? pinnedLifecycle(loadPack(), application.lifecycleKey, application.lifecycleVersion)
      : null
  const decisionOpen =
    pinned !== null && application !== undefined
      ? offersRequestMove(
          pinned,
          application.state,
          open.map((c) => c.ruleKey),
        )
      : application?.stateCategory === 'open' && open.some(clockOffersRequest)
  return {
    decisionOpen,
    exerciseDue: exercise?.currentDue ?? null,
  }
}

export function boundByClassification(
  mandatoryRuleKeys: readonly string[] | undefined,
  ruleKey: string | null,
): boolean {
  return ruleKey !== null && mandatoryRuleKeys?.includes(ruleKey) === true
}
