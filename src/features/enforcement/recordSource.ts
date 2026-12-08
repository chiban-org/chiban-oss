import { and, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { enforcementCases } from '@/db/schema'
import { hasFullRecordAccess } from '@/features/access/roles'
import { disclosedSql } from '@/features/disclosure/disclosedSql'
import {
  enforcementCaseVisibleTo,
  type PublicCaseView,
  publicExtras,
} from '@/features/enforcement/access'
import { caseStateLabel } from '@/features/enforcement/caseStates'
import { caseChip, caseOpenGroup } from '@/features/parcels/openGroups'
import {
  type ParcelRecordSummary,
  registerParcelRecordSource,
  type Viewer,
} from '@/features/parcels/recordSources'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

const CASE_TITLE = 'Code enforcement case'

type CaseRow = typeof enforcementCases.$inferSelect

function publicNote(
  row: CaseRow,
  extras: Pick<PublicCaseView, 'approvedComplaintText' | 'provisions' | 'orders'>,
): string {
  const dates = `Opened ${formatCivilDate(row.openedOn)}${row.closedOn === null ? '' : `, closed ${formatCivilDate(row.closedOn)}`}.`
  const provisions =
    extras.provisions.length === 0 ? [] : [`Provisions cited: ${extras.provisions.join('; ')}.`]
  const orders =
    extras.orders.length === 0
      ? []
      : [
          `Orders issued: ${extras.orders.map((o) => `${o.number} on ${formatCivilDate(o.issuedOn)}`).join(', ')}.`,
        ]
  return [row.publicSummary ?? '', ...extras.approvedComplaintText, dates, ...provisions, ...orders]
    .filter((part) => part !== '')
    .join(' ')
}

export async function summarizeCases(
  db: DbOrTx,
  ids: string[],
  viewer: Viewer,
  signal: AbortSignal,
): Promise<ParcelRecordSummary[]> {
  signal.throwIfAborted()
  const actor = viewer.kind === 'actor' ? viewer.actor : null
  const found = await db
    .select({
      row: enforcementCases,
      disclosed: disclosedSql('enforcement_case', enforcementCases.id).mapWith(Boolean),
    })
    .from(enforcementCases)
    .where(and(inArray(enforcementCases.id, ids), enforcementCaseVisibleTo(actor)))
  const rows = found.map((f) => f.row)
  const notes = new Map<string, string>()
  for (const { row } of found.filter((f) => f.disclosed)) {
    notes.set(row.id, publicNote(row, await publicExtras(db, row.id)))
  }
  return rows.map((row) => ({
    kind: 'enforcement_case',
    recordId: row.id,
    title: CASE_TITLE,
    type: { key: 'enforcement_case', label: CASE_TITLE },
    number: row.number,
    status: { label: caseStateLabel(row), chip: caseChip(row) },
    closed: caseOpenGroup(row) === null,
    openAs: caseOpenGroup(row),
    date: row.openedOn as CivilDate,
    dates: {
      filed: row.openedOn as CivilDate,
      issued: null,
      expires: null,
      closed: row.closedOn as CivilDate | null,
    },
    href: actor !== null && hasFullRecordAccess(actor) ? `/staff/enforcement/${row.id}` : null,
    note: notes.get(row.id) ?? null,
  }))
}

export function registerEnforcementRecordSource(): void {
  registerParcelRecordSource({ kind: 'enforcement_case', summarize: summarizeCases })
}

registerEnforcementRecordSource()
