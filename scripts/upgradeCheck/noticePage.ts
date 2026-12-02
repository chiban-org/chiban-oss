import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { loadPack } from '@/features/packs/loadPack'
import { type NoticeItemRow, noticeRows } from '@/test/packSuite/renderBoard'
import { sorted } from './pageText'

export interface NoticeSetRow {
  readonly id: string
  readonly subjectKind: string
  readonly subjectId: string
  readonly applicationId: string | null
  readonly anchorDate: string
}

export async function demoNoticeSets(db: Db): Promise<NoticeSetRow[]> {
  const result = await db.execute<{
    id: string
    subject_kind: string
    subject_id: string
    application_id: string | null
    anchor_date: string
  }>(
    sql`select id, subject_kind, subject_id, application_id, anchor_date::text as anchor_date
        from notice_sets order by anchor_date, created_at, id`,
  )
  return result.rows.map((row) => ({
    id: row.id,
    subjectKind: row.subject_kind,
    subjectId: row.subject_id,
    applicationId: row.application_id,
    anchorDate: row.anchor_date,
  }))
}

export async function noticeSetRows(db: Db, setId: string): Promise<string[][]> {
  const result = await db.execute<{
    requirement_key: string
    requirement_version: number
    source: 'pack_rule' | 'town_setting'
    channel: string
    recipient_name: string | null
    roles: string[]
    due_on: string
    counting_method: string
  }>(
    sql`select requirement_key, requirement_version, source, channel, recipient_name, roles,
               due_on::text as due_on, counting_method
        from notice_items where set_id = ${setId}`,
  )
  const items: NoticeItemRow[] = result.rows.map((row) => ({
    requirementKey: row.requirement_key,
    requirementVersion: row.requirement_version,
    source: row.source,
    channel: row.channel,
    recipientName: row.recipient_name,
    roles: row.roles,
    dueOn: row.due_on,
    countingMethod: row.counting_method,
  }))
  return sorted(noticeRows(items, loadPack()))
}
