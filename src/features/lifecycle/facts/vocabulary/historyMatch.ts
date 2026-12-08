import { and, eq, inArray, type SQL, type SQLWrapper, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import {
  applicationParcels,
  applications,
  citations,
  enforcementCases,
  inspections,
  orderServiceRecipients,
  projects,
  rtkRequests,
} from '@/db/schema'
import { adjacentParcels } from '@/features/abutters/adjacency'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { casesWithSubjectParties, subjectPartiesOf } from '@/features/parties/subjectParties'
import type { HistoryMatch } from './history'

export interface MatchInput {
  ref: CaseRef
  kinds: readonly CaseKind[]
  toleranceFt: number
  role: string | null
}

export type Matcher = (db: DbOrTx, input: MatchInput, signal: AbortSignal) => Promise<CaseRef[]>

const RECORD_OWNER = 'record_owner'

function folded(column: SQLWrapper): SQL {
  return sql`lower(btrim(${column}))`
}

function fold(value: string): string {
  return value.trim().toLowerCase()
}

const refs = (kind: CaseKind, ids: readonly { id: string }[]): CaseRef[] =>
  ids.map(({ id }) => ({ kind, id }))

async function applicationParcelIds(db: DbOrTx, applicationId: string): Promise<string[]> {
  const listed = await db
    .select({ id: applicationParcels.parcelId })
    .from(applicationParcels)
    .where(eq(applicationParcels.applicationId, applicationId))
  const project = await db
    .select({ id: projects.parcelId })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(applications.id, applicationId))
  return [...new Set([...listed, ...project].map((r) => r.id))]
}

async function applicationsOnParcels(db: DbOrTx, parcelIds: string[]): Promise<string[]> {
  const listed = await db
    .selectDistinct({ id: applicationParcels.applicationId })
    .from(applicationParcels)
    .where(inArray(applicationParcels.parcelId, parcelIds))
  const viaProject = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(inArray(projects.parcelId, parcelIds))
  return [...new Set([...listed, ...viaProject].map((r) => r.id))]
}

async function inspectedApplication(db: DbOrTx, inspectionId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: inspections.applicationId })
    .from(inspections)
    .where(eq(inspections.id, inspectionId))
  return row?.id ?? null
}

export async function parcelsOf(db: DbOrTx, ref: CaseRef): Promise<string[]> {
  if (ref.kind === 'application') return await applicationParcelIds(db, ref.id)
  if (ref.kind === 'inspection') {
    const applicationId = await inspectedApplication(db, ref.id)
    return applicationId === null ? [] : await applicationParcelIds(db, applicationId)
  }
  if (ref.kind !== 'enforcement_case' && ref.kind !== 'citation') return []
  const rows =
    ref.kind === 'enforcement_case'
      ? await db
          .select({ id: enforcementCases.parcelId })
          .from(enforcementCases)
          .where(eq(enforcementCases.id, ref.id))
      : await db
          .select({ id: enforcementCases.parcelId })
          .from(citations)
          .innerJoin(enforcementCases, eq(enforcementCases.id, citations.caseId))
          .where(eq(citations.id, ref.id))
  return rows.flatMap((r) => (r.id === null ? [] : [r.id]))
}

async function onParcels(db: DbOrTx, kind: CaseKind, parcelIds: string[]): Promise<CaseRef[]> {
  if (parcelIds.length === 0) return []
  if (kind === 'application') {
    return (await applicationsOnParcels(db, parcelIds)).map((id) => ({ kind, id }))
  }
  if (kind === 'enforcement_case') {
    const rows = await db
      .select({ id: enforcementCases.id })
      .from(enforcementCases)
      .where(inArray(enforcementCases.parcelId, parcelIds))
    return refs(kind, rows)
  }
  if (kind === 'citation') {
    const rows = await db
      .select({ id: citations.id })
      .from(citations)
      .innerJoin(enforcementCases, eq(enforcementCases.id, citations.caseId))
      .where(inArray(enforcementCases.parcelId, parcelIds))
    return refs(kind, rows)
  }
  if (kind !== 'inspection') return []
  const applicationIds = await applicationsOnParcels(db, parcelIds)
  if (applicationIds.length === 0) return []
  const rows = await db
    .select({ id: inspections.id })
    .from(inspections)
    .where(inArray(inspections.applicationId, applicationIds))
  return refs(kind, rows)
}

async function eachKind(
  kinds: readonly CaseKind[],
  find: (kind: CaseKind) => Promise<CaseRef[]>,
): Promise<CaseRef[]> {
  const out: CaseRef[] = []
  for (const kind of new Set(kinds)) out.push(...(await find(kind)))
  return out
}

const byParcel: Matcher = async (db, input) => {
  const parcels = await parcelsOf(db, input.ref)
  return await eachKind(input.kinds, (kind) => onParcels(db, kind, parcels))
}

const byAdjacentParcel: Matcher = async (db, input, signal) => {
  const parcels = await parcelsOf(db, input.ref)
  const adjacent = await adjacentParcels(db, parcels, input.toleranceFt, signal)
  return await eachKind(input.kinds, (kind) => onParcels(db, kind, adjacent))
}

interface Identity {
  name: string
  address: string
}

async function respondentOf(db: DbOrTx, ref: CaseRef): Promise<Identity | null> {
  if (ref.kind === 'citation') {
    const [row] = await db
      .select({ name: citations.violatorName, address: citations.violatorAddress })
      .from(citations)
      .where(eq(citations.id, ref.id))
    return row ?? null
  }
  if (ref.kind !== 'enforcement_order') return null
  const [row] = await db
    .select({ name: orderServiceRecipients.name, address: orderServiceRecipients.address })
    .from(orderServiceRecipients)
    .where(
      and(
        eq(orderServiceRecipients.orderId, ref.id),
        eq(orderServiceRecipients.role, RECORD_OWNER),
      ),
    )
  return row ?? null
}

async function withRespondent(db: DbOrTx, kind: CaseKind, who: Identity): Promise<CaseRef[]> {
  if (kind === 'citation') {
    const rows = await db
      .select({ id: citations.id })
      .from(citations)
      .where(
        and(
          eq(folded(citations.violatorName), fold(who.name)),
          eq(folded(citations.violatorAddress), fold(who.address)),
        ),
      )
    return refs(kind, rows)
  }
  if (kind !== 'enforcement_order') return []
  const rows = await db
    .selectDistinct({ id: orderServiceRecipients.orderId })
    .from(orderServiceRecipients)
    .where(
      and(
        eq(orderServiceRecipients.role, RECORD_OWNER),
        eq(folded(orderServiceRecipients.name), fold(who.name)),
        eq(folded(orderServiceRecipients.address), fold(who.address)),
      ),
    )
  return refs(kind, rows)
}

const byRespondent: Matcher = async (db, input) => {
  const who = await respondentOf(db, input.ref)
  if (who === null) return []
  return await eachKind(input.kinds, (kind) => withRespondent(db, kind, who))
}

const byRequester: Matcher = async (db, input) => {
  if (input.ref.kind !== 'records_request' || !input.kinds.includes('records_request')) return []
  const [row] = await db
    .select({ contact: rtkRequests.requesterContact })
    .from(rtkRequests)
    .where(eq(rtkRequests.id, input.ref.id))
  if (row?.contact == null || row.contact.trim() === '') return []
  const rows = await db
    .select({ id: rtkRequests.id })
    .from(rtkRequests)
    .where(eq(folded(rtkRequests.requesterContact), fold(row.contact)))
  return refs('records_request', rows)
}

const byRegisteredParty: Matcher = async (db, input) => {
  if (input.role === null) return []
  const parties = await subjectPartiesOf(db, input.ref, input.role)
  const found = await casesWithSubjectParties(
    db,
    parties.map((p) => p.id),
    input.role,
  )
  return found.filter((c) => input.kinds.includes(c.kind))
}

const MATCHERS = new Map<HistoryMatch, Matcher>([
  ['registered_party', byRegisteredParty],
  ['parcel', byParcel],
  ['adjacent_parcel', byAdjacentParcel],
  ['respondent', byRespondent],
  ['requester', byRequester],
])

export function matcherFor(match: HistoryMatch): Matcher {
  return MATCHERS.get(match) ?? (() => Promise.resolve([]))
}
