import { and, asc, eq, inArray, isNull, lt, notExists, notInArray, or, sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseDisclosures, clocks } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadFactContext } from '@/features/lifecycle/facts/evaluate'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { dependsOnCredential, disclosedWithExpiredCredential } from './credentialExpiry'
import { undisclosedWithAgedEvents } from './eventAge'
import { dependsOnDeadline, disclosureHolds, disclosureRuleOf, noonOf } from './rules'
import { liveDisclosure, replaceDisclosure, supersedeDisclosure } from './store'

async function dropRuleRow(tx: Tx, ref: CaseRef): Promise<void> {
  if ((await liveDisclosure(tx, ref, 'rule')) === null) return
  if ((await lockCaseRow(tx, ref)) === null) return
  await supersedeDisclosure(tx, ref, 'rule', new Date())
}

export async function refreshDisclosure(
  tx: Tx,
  ref: CaseRef,
  now: Date,
  signal: AbortSignal,
): Promise<void> {
  await refreshAsOf(tx, ref, now, signal)
}

async function refreshAsOf(tx: Tx, ref: CaseRef, now: Date, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  const rule = disclosureRuleOf(loadPack(), ref.kind)
  if (rule === null) {
    await dropRuleRow(tx, ref)
    return
  }
  if ((await lockCaseRow(tx, ref)) === null) return
  const onDate = await townToday(tx, now, signal)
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
  const rules = loadPack().disclosure ?? []
  const kinds: CaseKind[] = rules.map((rule) => rule.caseKind)
  const watched: CaseKind[] = rules.filter(dependsOnDeadline).map((rule) => rule.caseKind)
  await tx
    .update(caseDisclosures)
    .set({ supersededAt: new Date() })
    .where(
      and(
        eq(caseDisclosures.source, 'rule'),
        isNull(caseDisclosures.supersededAt),
        kinds.length === 0 ? sql`true` : notInArray(caseDisclosures.caseKind, kinds),
      ),
    )
  if (kinds.length === 0) return
  const candidates = await tx
    .selectDistinct({ kind: clocks.caseKind, id: clocks.caseId })
    .from(clocks)
    .where(
      and(
        inArray(clocks.caseKind, kinds),
        inArray(clocks.status, ['running', 'overdue', 'lapsed']),
        lt(clocks.currentDue, today),
        or(
          inArray(clocks.caseKind, watched),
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
      ),
    )
    .orderBy(asc(clocks.caseKind), asc(clocks.caseId))
  const credentialKinds: CaseKind[] = rules.filter(dependsOnCredential).map((r) => r.caseKind)
  const expired = await disclosedWithExpiredCredential(tx, credentialKinds, today)
  const aged = await undisclosedWithAgedEvents(tx, rules, today)
  const seen = new Set<string>()
  const due = [...candidates, ...expired, ...aged].filter((c) => {
    const key = `${c.kind}:${c.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  for (const candidate of due) {
    await refreshAsOf(tx, { kind: candidate.kind, id: candidate.id }, noonOf(today), signal)
  }
}
