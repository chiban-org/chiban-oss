import { afterEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { requestDues } from '@/features/rtk/requestDues'
import { listRtkRequestPage, rtkRequestFacets } from '@/features/rtk/requestList'
import type { RequestListFilters } from '@/features/rtk/requestListParams'
import { logRequest } from '@/features/rtk/requests'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_PROMPTLY,
  XX_PROMPTLY_REOPENED,
  XX_RECORDS_REOPENING,
} from '@/test/packs/xx/recordsVocabulary'
import { seedParcelWorld, staffActor } from '@/test/parcels'
import { addDays, type CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
const at = (on: string) => new Date(`${on}T16:00:00Z`)
let handle: TestDb
let custodian: Actor

function undatedRuleFirst(): StatePack {
  const manifest = XX_RECORDS_REOPENING.manifest
  const undated = (r: { key: string }) => r.key === XX_PROMPTLY || r.key === XX_PROMPTLY_REOPENED
  const rules = [...manifest.rules.filter(undated), ...manifest.rules.filter((r) => !undated(r))]
  return { ...XX_RECORDS_REOPENING, manifest: { ...manifest, rules } }
}

async function worldUnder(pack: StatePack): Promise<void> {
  setActivePackForTest(pack)
  handle = await makeTestDb()
  await seedParcelWorld(handle.db)
  custodian = await staffActor(handle.db, 'records_custodian')
}

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function logged(): Promise<string> {
  const request = await logRequest(
    handle.db,
    custodian,
    { receivedOn: d('2026-11-02'), receivedVia: 'email', description: 'Harbour survey' },
    signal,
    at('2026-11-02'),
  )
  if (!request.ok) throw new AppError(ErrorIds.DB_INVARIANT, request.error)
  return request.value.requestId
}

async function listed(filters: RequestListFilters, today: CivilDate) {
  return await listRtkRequestPage(
    handle.db,
    custodian,
    { filters, limit: 25, offset: 0, today },
    signal,
  )
}

describe.each([
  ['dated', XX_RECORDS_REOPENING],
  ['undated', undatedRuleFirst()],
])('a request whose pack declares its %s clock rule first, both started on receipt', (_, pack) => {
  it('lists the dated response due, and files the request as overdue once it passes', async () => {
    await worldUnder(pack)
    const requestId = await logged()
    const due = (await requestDues(handle.db, requestId)).runningDue
    if (due === null) throw new AppError(ErrorIds.DB_INVARIANT, 'no running due')
    const late = addDays(due, 1)
    expect((await listed({}, late)).rows).toMatchObject([{ id: requestId, dueOn: due }])
    expect((await listed({ due: ['overdue'] }, late)).rows.map((r) => r.id)).toEqual([requestId])
    expect((await listed({ due: ['none'] }, late)).rows).toEqual([])
    const facets = await rtkRequestFacets(
      handle.db,
      custodian,
      { filters: {}, today: late },
      signal,
    )
    expect(facets.due.get('overdue')).toBe(1)
    expect(facets.due.get('none') ?? 0).toBe(0)
  })
})
