import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { loadAdministrativeAppeals } from '@/features/appeals/adminAppeals'
import { packInfo } from '@/features/packs/packInfo'
import { rtkRequestView } from '@/features/rtk/requests'
import { requestRows } from '@/test/packSuite/renderCases'
import type { CivilDate } from '@/types/civilDate'
import type { PageContext } from './pageText'

export interface RequestRow {
  readonly id: string
  readonly number: string
}

export async function demoRequests(db: Db): Promise<RequestRow[]> {
  const result = await db.execute<{ id: string; number: string }>(
    sql`select id, number from rtk_requests order by number`,
  )
  return result.rows.map((row) => ({ id: row.id, number: row.number }))
}

export async function requestPageRows(
  context: PageContext,
  request: RequestRow,
  today: CivilDate,
): Promise<string[][]> {
  const view = await rtkRequestView(context.db, context.staff, request.id, today, context.signal)
  return view.ok ? requestRows(view.value) : [['not_found']]
}

export async function appealRegisterRows(context: PageContext): Promise<string[][]> {
  const lines = await loadAdministrativeAppeals(
    context.db,
    context.staff,
    context.signal,
    context.now,
  )
  if (lines === null) return [['no permission']]
  return lines.map((line) => [
    line.applicationNumber,
    line.typeLabel,
    line.decidedOnText,
    line.statusText,
  ])
}

export function packRows(): string[][] {
  const info = packInfo()
  return [
    ['id', info.id],
    ['version', info.version],
    ['hash', info.hash],
  ]
}
