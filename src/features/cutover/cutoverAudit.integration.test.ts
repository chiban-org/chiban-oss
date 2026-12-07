import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, auditLog } from '@/db/schema'
import { importCutoverCsv } from '@/features/cutover/importCutover'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { buildingRow, type CutoverTestRow, cutoverCsv, electricalRow } from '@/test/cutoverRows'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
const NOW = new Date('2027-06-01T16:00:00Z')
const GATE_NOTE = 'Status carried from the prior system; gates not evaluated'
let handle: TestDb
let world: PermitWorld

beforeAll(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db, {
    starters: ['nh.starter.electrical', 'nh.starter.building'],
  })
})
afterAll(async () => {
  await handle.drop()
})

async function transitionNotes(row: CutoverTestRow) {
  const result = await importCutoverCsv(
    handle.db,
    world.staff,
    { bytes: cutoverCsv([row]), dryRun: false, now: NOW },
    signal,
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, result.error)
  const [line] = result.value.rows
  const [app] = await handle.db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.number, line?.applicationNumber ?? ''))
  const audits = await handle.db
    .select({ before: auditLog.before, after: auditLog.after })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, app?.id ?? ''), eq(auditLog.action, 'application.transition')))
    .orderBy(asc(auditLog.at))
  return {
    errors: line?.errors,
    notes: audits.map((a) => [
      (a.before as { state?: string }).state,
      (a.after as { state?: string; note?: string }).state,
      (a.after as { note?: string }).note ?? null,
    ]),
  }
}

describe('the audit an imported record leaves', () => {
  it('marks the filing and every carried move as carried without gates', async () => {
    const { errors, notes } = await transitionNotes(electricalRow('A-1'))
    expect(errors).toEqual([])
    expect(notes.length).toBeGreaterThan(1)
    expect(notes[0]).toEqual(['draft', 'submitted', GATE_NOTE])
    expect(notes.every(([, , note]) => note === GATE_NOTE)).toBe(true)
  })

  it('marks the review a building row is carried into after its record-only finding', async () => {
    const { errors, notes } = await transitionNotes(
      buildingRow('A-2', { state: 'under_review', completed_date: '2027-03-05' }),
    )
    expect(errors).toEqual([])
    expect(notes).toEqual([
      ['draft', 'submitted', GATE_NOTE],
      ['submitted', 'under_review', GATE_NOTE],
    ])
  })
})
