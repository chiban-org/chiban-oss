import { and, asc, eq, inArray, lt, notExists, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseDisclosures, clocks } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { disclosureHolds, disclosureRuleOf, noonOf } from './rules'
import { liveDisclosure, replaceDisclosure } from './store'

export async function refreshDisclosure(
  tx: Tx,
  ref: CaseRef,
  onDate: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const rule = disclosureRuleOf(loadPack(), ref.kind)
  if (rule === null) return
  if ((await lockCaseRow(tx, ref)) === null) return
  const now = noonOf(onDate)
  const holds = disclosureHolds(rule, await loadFactContext(tx, ref, signal, {}, now))
  const live = await liveDisclosure(tx, ref, 'rule')
  if ((live?.disclosed ?? false) === holds) return
  await replaceDisclosure(
    tx,
    ref,
    { source: 'rule', disclosed: holds, ground: null, decidedBy: null, decidedOn: onDate },
    new Date(),
  )
}

export async function refreshDisclosuresForDay(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  signal.throwIfAborted()
  const kinds: CaseKind[] = (loadPack().disclosure ?? []).map((rule) => rule.caseKind)
  if (kinds.length === 0) return
  const candidates = await tx
    .selectDistinct({ kind: clocks.caseKind, id: clocks.caseId })
    .from(clocks)
    .where(
      and(
        inArray(clocks.caseKind, kinds),
        inArray(clocks.status, ['running', 'overdue', 'lapsed']),
        lt(clocks.currentDue, today),
        notExists(
          tx
            .select({ one: sql`1` })
            .from(caseDisclosures)
            .where(
              and(
                eq(caseDisclosures.caseKind, clocks.caseKind),
                eq(caseDisclosures.caseId, clocks.caseId),
                eq(caseDisclosures.source, 'rule'),
                eq(caseDisclosures.disclosed, true),
                sql`${caseDisclosures.supersededAt} is null`,
              ),
            ),
        ),
      ),
    )
    .orderBy(asc(clocks.caseKind), asc(clocks.caseId))
  for (const candidate of candidates) {
    await refreshDisclosure(tx, { kind: candidate.kind, id: candidate.id }, today, signal)
  }
}
