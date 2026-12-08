import { and, eq, inArray } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import {
  type CitationRow,
  citations,
  enforcementCases,
  users,
  violationFindings,
} from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import {
  citationLifecycleOf,
  openIssuedCitation,
  withResponseDue,
} from '@/features/citations/citationCase'
import { citationBoardName, storeCitationDocument } from '@/features/citations/citationPdf'
import { packCitationRule } from '@/features/citations/citationRule'
import { curePeriodOpen } from '@/features/citations/curePeriod'
import { entriesOfferedFor } from '@/features/citations/fineSchedule'
import { type CitationService, serviceProblem } from '@/features/citations/issueChecks'
import { citationResponseDue, optionValuesAtIssue } from '@/features/citations/responseDue'
import { designationOn } from '@/features/enforcement/designations'
import { nextEnforcementNumber } from '@/features/enforcement/numbering'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type { CitationRule } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type { CitationService }

export interface IssueCitationInput {
  caseId: string
  findingId: string
  fineEntryId: string
  issuedOn: CivilDate
  issuedAtMinute: number
  violatorName: string
  violatorAddress: string
  offenseOn: CivilDate
  offenseAtMinute: number
  facts: string
  service: CitationService
  deliveredToOfficial: { name: string; on: CivilDate }
}

export type IssueCitationError =
  | 'forbidden'
  | 'not_found'
  | 'case_closed'
  | 'no_citation_rule'
  | 'finding_not_open'
  | 'not_offered'
  | 'not_designated'
  | 'future_date'
  | 'offense_after_issue'
  | 'method_not_allowed'
  | 'service_facts_missing'
  | 'delivery_before_issue'
  | 'citation_open'
  | 'cure_period_open'

const CLOSED_CASE_STATUSES: readonly string[] = ['resolved', 'closed']
export const OPEN_CITATION_STATUSES = ['issued', 'hearing_requested'] as const

function dateProblem(input: IssueCitationInput, today: CivilDate): IssueCitationError | null {
  const dates = [input.issuedOn, input.offenseOn, input.deliveredToOfficial.on]
  if (dates.some((date) => date > today)) return 'future_date'
  if (
    input.offenseOn > input.issuedOn ||
    (input.offenseOn === input.issuedOn && input.offenseAtMinute > input.issuedAtMinute)
  ) {
    return 'offense_after_issue'
  }
  if (input.deliveredToOfficial.on < input.issuedOn) return 'delivery_before_issue'
  return null
}

async function responseDueFor(
  tx: Tx,
  rule: CitationRule,
  issued: { issuedOn: CivilDate; issuedAtMinute: number },
  signal: AbortSignal,
) {
  return citationResponseDue(rule, issued.issuedOn, await optionValuesAtIssue(tx, issued, signal), {
    calendar: await loadTownCalendar(tx, signal),
    packVersion: loadPack().version,
  })
}

function serviceColumns(service: CitationService) {
  return {
    serviceMethod: service.method,
    violatorAbsent: service.method === 'adult_on_premises' && service.violatorAbsent,
    postingAttempts: service.method === 'posting' ? service.attempts.trim() : null,
  }
}

export async function issueCitation(
  db: Db,
  store: ObjectStore,
  actor: Actor,
  input: IssueCitationInput,
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<Result<{ citationId: string; number: string }, IssueCitationError>> {
  signal.throwIfAborted()
  if (!(await requireCapability(db, actor.userId, 'enforcement.manage', signal)).ok) {
    return err('forbidden')
  }
  const rule = packCitationRule()
  if (rule === null) return err('no_citation_rule')
  return await transactionResult(db, async (tx: Tx) => {
    await lockClosuresShared(tx)
    const [kase] = await tx
      .select()
      .from(enforcementCases)
      .where(eq(enforcementCases.id, input.caseId))
      .for('update')
    if (kase === undefined) return err('not_found')
    if (CLOSED_CASE_STATUSES.includes(kase.status)) return err('case_closed')
    const [finding] = await tx
      .select()
      .from(violationFindings)
      .where(and(eq(violationFindings.id, input.findingId), eq(violationFindings.caseId, kase.id)))
    if (finding === undefined) return err('not_found')
    if (finding.status !== 'open') return err('finding_not_open')
    const [open] = await tx
      .select({ id: citations.id })
      .from(citations)
      .where(
        and(eq(citations.findingId, finding.id), inArray(citations.status, OPEN_CITATION_STATUSES)),
      )
    if (open !== undefined) return err('citation_open')
    const curing = { caseId: kase.id, findingId: finding.id, on: input.issuedOn }
    if (await curePeriodOpen(tx, curing)) return err('cure_period_open')
    const problem = dateProblem(input, await townToday(tx, now, signal))
    if (problem !== null) return err(problem)
    const offered = await entriesOfferedFor(
      tx,
      { caseCreatedAt: kase.createdAt, provisionKind: finding.provisionKind, on: input.issuedOn },
      signal,
    )
    const entry = offered.find((e) => e.id === input.fineEntryId)
    if (entry === undefined) return err('not_offered')
    const designation = await designationOn(tx, actor.userId, input.issuedOn)
    if (designation === null) return err('not_designated')
    const service = serviceProblem(rule, input.service)
    if (service !== null) return err(service)
    const { number } = await nextEnforcementNumber(tx, 'CT', now, signal)
    const [officer] = await tx.select().from(users).where(eq(users.id, actor.userId))
    const response = await responseDueFor(tx, rule, input, signal)
    const lifecycle = citationLifecycleOf()
    const [inserted] = await tx
      .insert(citations)
      .values({
        caseId: kase.id,
        findingId: finding.id,
        fineEntryId: entry.id,
        number,
        ruleKey: rule.key,
        ruleVersion: rule.version,
        issuedOn: input.issuedOn,
        issuedAtMinute: input.issuedAtMinute,
        violatorName: input.violatorName.trim(),
        violatorAddress: input.violatorAddress.trim(),
        offenseOn: input.offenseOn,
        offenseAtMinute: input.offenseAtMinute,
        facts: input.facts.trim(),
        ordinanceSection: entry.ordinanceSection,
        fineLabel: entry.label,
        fineCents: entry.fineCents,
        uncontestedFineCents: entry.uncontestedFineCents,
        contestedMaxCents: entry.contestedMaxCents,
        officerId: actor.userId,
        officerName: officer?.displayName ?? '',
        ...serviceColumns(input.service),
        deliveredToOfficialName: input.deliveredToOfficial.name.trim(),
        deliveredToOfficialOn: input.deliveredToOfficial.on,
        responseDue: response.due,
        state: PRE_FILING_STATE,
        stateCategory: 'intake',
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
        rowVersion: 0,
      })
      .returning()
    if (inserted === undefined) return err('not_found')
    await openIssuedCitation(
      tx,
      actor,
      { citationId: inserted.id, caseId: kase.id, issuedOn: input.issuedOn, response },
      { signal, now },
    )
    const [opened] = await tx.select().from(citations).where(eq(citations.id, inserted.id))
    if (opened === undefined) return err('not_found')
    const row = await withResponseDue(tx, opened)
    await attachCitationDocument(
      tx,
      store,
      actor,
      { row, rule, property: kase.locationText, officerTitle: designation.title },
      signal,
    )
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'enforcement.citation_issued',
        entityType: 'citation',
        entityId: row.id,
        after: { number, caseId: kase.id, findingId: finding.id, fineEntryId: entry.id },
      },
      signal,
    )
    return ok({ citationId: row.id, number })
  })
}

async function attachCitationDocument(
  tx: Tx,
  store: ObjectStore,
  actor: Actor,
  input: { row: CitationRow; rule: CitationRule; property: string; officerTitle: string },
  signal: AbortSignal,
): Promise<void> {
  const documentId = await storeCitationDocument(
    tx,
    store,
    actor,
    {
      citation: input.row,
      rule: input.rule,
      property: input.property,
      officerTitle: input.officerTitle,
      boardName: await citationBoardName(tx, signal),
    },
    signal,
  )
  await tx.update(citations).set({ documentId }).where(eq(citations.id, input.row.id))
}
