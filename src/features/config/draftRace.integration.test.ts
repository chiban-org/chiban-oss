import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { configVersions } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { publishSavedDraft } from '@/features/config/publish'
import { saveDraft } from '@/features/config/store'
import { FEE_BODY, saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb
let admin: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  admin = await staffActor(handle.db, 'admin')
  await saveAndPublish(handle.db, admin, 'fee_schedule', 'bp-fees', FEE_BODY)
})

afterEach(async () => {
  await handle.drop()
})

const withRenewal = (cents: number) => ({
  ...FEE_BODY,
  lines: FEE_BODY.lines.map((line) =>
    line.code === 'renewal' ? { ...line, expr: { op: 'flat', cents } } : line,
  ),
})

describe('two editors saving the same draft', () => {
  it('refuses to publish a draft another editor changed after it was saved', async () => {
    const first = await saveDraft(
      handle.db,
      admin,
      { kind: 'fee_schedule', key: 'bp-fees', body: withRenewal(5000) },
      signal,
    )
    if (!first.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'fixture draft failed')
    const second = await saveDraft(
      handle.db,
      admin,
      { kind: 'fee_schedule', key: 'bp-fees', body: withRenewal(7000) },
      signal,
    )
    expect(second).toMatchObject({ ok: true, value: { versionId: first.value.versionId } })
    const published = await publishSavedDraft(
      handle.db,
      admin,
      { ...first.value, effectiveOn: '2027-05-01' as CivilDate },
      signal,
    )
    expect(published).toEqual({ ok: false, error: 'draft_changed' })
    const [row] = await handle.db
      .select({ status: configVersions.status })
      .from(configVersions)
      .where(eq(configVersions.id, first.value.versionId))
    expect(row?.status).toBe('draft')
  })
})
