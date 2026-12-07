import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { SEED_ACTOR } from '@/test/migrationSeeds'
import { migrationsBefore, seedApplicationRows } from '@/test/migrationsBefore'

const signal = new AbortController().signal
let handle: TestDb
const applicationId = randomUUID()
let hearingId: string
let applicationSetId: string
let decisionSetId: string

async function insertedId(text: ReturnType<typeof sql>): Promise<string> {
  const rows = (await handle.db.execute<{ id: string }>(text)).rows
  return rows[0]?.id ?? ''
}

beforeAll(async () => {
  handle = await makeEmptyDb()
  const old = await applyMigrations(handle.db, signal, await migrationsBefore('_hearing_owners'))
  expect(old.ok).toBe(true)
  await seedApplicationRows(handle.db, [applicationId])
  const boardId = await insertedId(sql`select id from boards order by kind limit 1`)
  const meetingId = await insertedId(
    sql`insert into board_meetings (board_id, meeting_date, kind, created_by)
      values (${boardId}, '2027-04-15', 'regular', ${SEED_ACTOR}) returning id`,
  )
  applicationSetId = await insertedId(
    sql`insert into notice_sets (subject_kind, subject_id, application_id, anchor_date)
      values ('hearing', gen_random_uuid(), ${applicationId}, '2027-04-15') returning id`,
  )
  decisionSetId = await insertedId(
    sql`insert into notice_sets (subject_kind, subject_id, anchor_date)
      values ('decision', gen_random_uuid(), '2027-04-15') returning id`,
  )
  hearingId = await insertedId(
    sql`insert into hearings (application_id, meeting_id, kind, notice_set_id, created_by)
      values (${applicationId}, ${meetingId}, 'public_hearing', ${applicationSetId}, ${SEED_ACTOR})
      returning id`,
  )
  expect(await applyMigrations(handle.db, signal)).toEqual({ ok: true, value: { applied: true } })
})
afterAll(async () => {
  await handle.drop()
})

async function ownerOfSet(id: string) {
  const rows = (
    await handle.db.execute<{ kind: string | null; id: string | null }>(
      sql`select owner_case_kind as kind, owner_case_id as id from notice_sets where id = ${id}`,
    )
  ).rows
  return rows[0]
}

describe('the hearing owners migration', () => {
  it('gives every existing hearing its application as owner', async () => {
    const rows = (
      await handle.db.execute<{ kind: string; id: string }>(
        sql`select case_kind as kind, case_id as id from hearings where id = ${hearingId}`,
      )
    ).rows
    expect(rows).toEqual([{ kind: 'application', id: applicationId }])
  })

  it('gives a notice set written for an application that application as owner', async () => {
    expect(await ownerOfSet(applicationSetId)).toEqual({ kind: 'application', id: applicationId })
  })

  it('leaves a notice set with no application without an owner', async () => {
    expect(await ownerOfSet(decisionSetId)).toEqual({ kind: null, id: null })
  })
})
