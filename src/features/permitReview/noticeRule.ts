import { and, desc, eq, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { clocks } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { rulesForEvent } from '@/features/clocks/ruleEngine'
import { effectiveBindings } from '@/features/config/bindings'
import { loadPack } from '@/features/packs/loadPack'

export function reviewNoticeRuleKey(app: ApplicationContext): string | null {
  const pack = loadPack()
  const bound = new Set(effectiveBindings(app.typeBody, pack))
  return rulesForEvent(pack.rules, 'review_hearing_scheduled', bound)[0]?.key ?? null
}

export async function currentNoticeClock(
  tx: Tx,
  applicationId: string,
  ruleKey: string | null,
): Promise<typeof clocks.$inferSelect | null> {
  if (ruleKey === null) return null
  const [clock] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
  return clock ?? null
}

export async function supersedeNoticeClocks(
  tx: Tx,
  applicationId: string,
  ruleKey: string | null,
): Promise<void> {
  if (ruleKey === null) return
  await tx
    .update(clocks)
    .set({ status: 'superseded', supersededReason: 'hearing_rescheduled' })
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        ne(clocks.status, 'superseded'),
      ),
    )
}

export async function hearingNoticeClock(
  tx: Tx,
  clockId: string | null,
): Promise<typeof clocks.$inferSelect | null> {
  if (clockId === null) return null
  const [clock] = await tx.select().from(clocks).where(eq(clocks.id, clockId))
  return clock ?? null
}
