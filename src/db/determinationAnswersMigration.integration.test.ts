import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { migrationsBefore, seedApplicationRows } from '@/test/migrationsBefore'

const signal = new AbortController().signal
const opened: TestDb[] = []
const ACTOR = '00000000-0000-4000-8000-000000000001'
const APP_A = '00000000-0000-4000-8000-0000000000a1'
const APP_B = '00000000-0000-4000-8000-0000000000b2'

afterAll(async () => {
  await Promise.all(opened.map((h) => h.drop()))
})

describe('pack_determinations migration', () => {
  it('moves every determination row into determination_answers with its details', async () => {
    const handle = await makeEmptyDb()
    opened.push(handle)
    const q = async (text: ReturnType<typeof sql>) => (await handle.db.execute(text)).rows
    expect(
      (await applyMigrations(handle.db, signal, await migrationsBefore('pack_determinations'))).ok,
    ).toBe(true)
    await seedApplicationRows(handle.db, [APP_A, APP_B])
    await q(sql`insert into regional_impact_determinations (application_id, determination, previous_board_ref, determined_on, determined_by)
      values (${APP_A}, 'previously_determined', 'ZBA case 2026-14', '2027-03-01', ${ACTOR})`)
    await q(sql`insert into des_proximity_determinations (application_id, suggested, determination, reason, determined_by, determined_on)
      values (${APP_A}, ${JSON.stringify({ state: 'known', value: { within: false, withinFt: 612.5 } })}::jsonb, 'not_within', 'Measured from the building site.', ${ACTOR}, '2027-03-02')`)
    await q(sql`insert into source_water_determinations (application_id, determination, supplier_key, determined_by, determined_on)
      values (${APP_B}, 'within', 'fernhollow_water', ${ACTOR}, '2027-03-03')`)
    expect((await applyMigrations(handle.db, signal)).ok).toBe(true)
    expect(await q(sql`select * from determination_answers order by determination_key`)).toEqual([
      {
        application_id: APP_B,
        determination_key: 'me.source_water',
        answer: 'within',
        reference: null,
        suggested: null,
        reason: null,
        supplier_key: 'fernhollow_water',
        determined_on: '2027-03-03',
        determined_by: ACTOR,
      },
      {
        application_id: APP_A,
        determination_key: 'nh.des_proximity',
        answer: 'not_within',
        reference: null,
        suggested: { state: 'known', value: { within: false, withinFt: 612.5 } },
        reason: 'Measured from the building site.',
        supplier_key: null,
        determined_on: '2027-03-02',
        determined_by: ACTOR,
      },
      {
        application_id: APP_A,
        determination_key: 'nh.regional_impact',
        answer: 'previously_determined',
        reference: 'ZBA case 2026-14',
        suggested: null,
        reason: null,
        supplier_key: null,
        determined_on: '2027-03-01',
        determined_by: ACTOR,
      },
    ])
    expect(
      await q(sql`select to_regclass('regional_impact_determinations') as a,
        to_regclass('des_proximity_determinations') as b,
        to_regclass('source_water_determinations') as c`),
    ).toEqual([{ a: null, b: null, c: null }])
  })
})
