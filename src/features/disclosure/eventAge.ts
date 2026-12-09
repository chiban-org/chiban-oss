import { and, asc, eq, lte, notExists, or, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseDisclosures, caseEvents } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import type { FactCondition, OnlyWhen } from '@/features/packs/schema/factConditions'
import { addDays, type CivilDate } from '@/types/civilDate'

interface EventAge {
  event: string
  days: number
}

function agesIn(cond: OnlyWhen): EventAge[] {
  const list: FactCondition[] = Array.isArray(cond) ? cond : [cond]
  return list.flatMap((c): EventAge[] => {
    if (c.fact === 'eventDate') {
      return [{ event: c.event, days: c.onOrBefore.daysBeforeTransition }]
    }
    return c.fact === 'atLeast' ? agesIn(c.of) : []
  })
}

export async function undisclosedWithAgedEvents(
  tx: Tx,
  rules: readonly DisclosureRule[],
  today: CivilDate,
): Promise<CaseRef[]> {
  const aged = rules.flatMap((rule) =>
    agesIn(rule.disclosable).map((age) =>
      and(
        eq(caseEvents.caseKind, rule.caseKind),
        eq(caseEvents.eventKey, age.event),
        lte(caseEvents.effectiveOn, addDays(today, -age.days)),
      ),
    ),
  )
  if (aged.length === 0) return []
  return await tx
    .selectDistinct({ kind: caseEvents.caseKind, id: caseEvents.caseId })
    .from(caseEvents)
    .where(
      and(
        or(...aged),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(caseDisclosures)
            .where(
              and(
                eq(caseDisclosures.caseKind, caseEvents.caseKind),
                eq(caseDisclosures.caseId, caseEvents.caseId),
                eq(caseDisclosures.source, 'rule'),
                eq(caseDisclosures.disclosed, true),
                sql`${caseDisclosures.supersededAt} is null`,
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(caseEvents.caseKind), asc(caseEvents.caseId))
}
