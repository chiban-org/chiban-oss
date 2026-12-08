import { eq, isNull, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  appeals,
  applications,
  boardMemberships,
  caseHolds,
  clocks,
  codeEditionRecords,
  importExceptions,
  inspections,
  parcels,
  users,
} from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { loadActor } from '@/features/auth/actor'
import { listClockAdjustments } from '@/features/clocks/clockOverrides'
import { demoUsers, type SeedDemoDeps, seedDemo } from '@/features/demo/seedDemo'
import { listFeeOverrides } from '@/features/fees/feeOverrides'
import { listAliasOverrides } from '@/features/parcels/aliasOverrides'
import { getPublicParcelView } from '@/features/parcels/publicParcelView'
import { getStaffParcelView } from '@/features/parcels/staffParcelView'
import { listUnresolvedLinks } from '@/features/parcels/unresolvedList'
import { getTownSettings } from '@/features/town/settings'
import { makeTestDb, type TestDb } from '@/test/db'
import { DEMO_SEED_INSTANT, demoSeedDeps, useDemoStoryClock } from '@/test/demoSeedDeps'
import { countDemoRows, demoActorOf } from '@/test/demoSeedFixture'

let handle: TestDb
const signal = new AbortController().signal
let SEED_DEPS: SeedDemoDeps

beforeAll(async () => {
  useDemoStoryClock()
  handle = await makeTestDb()
  SEED_DEPS = await demoSeedDeps()
})
afterAll(async () => {
  vi.useRealTimers()
  await handle.drop()
})

async function counts(): Promise<Record<string, number>> {
  return await countDemoRows(handle)
}

describe('seedDemo', () => {
  it('creates Alder Pond, default grants, and one user per role', async () => {
    const report = await seedDemo(handle.db, signal, SEED_DEPS)
    expect(report.usersCreated).toBe(demoUsers().length)
    const town = await getTownSettings(handle.db, signal)
    expect(town).toEqual({
      ok: true,
      value: {
        name: 'Town of Alder Pond',
        stateCode: 'NH',
        timeZone: 'America/New_York',
        basemapRasterUrl: null,
        basemapAttribution: null,
        records: { requireResidencyStatement: false },
      },
    })
    const emails = (await handle.db.select({ email: users.email }).from(users)).map((u) => u.email)
    const seated = await handle.db
      .select({ email: users.email })
      .from(boardMemberships)
      .innerJoin(users, eq(users.id, boardMemberships.userId))
    const expected = new Set([...demoUsers().map((u) => u.email), ...seated.map((u) => u.email)])
    expect(emails.sort()).toEqual([...expected].sort())
    expect(emails.every((e) => e.endsWith('@alderpond.example'))).toBe(true)
  }, 240_000)

  it('names the fifteen seeded users by short role', () => {
    expect(
      demoUsers()
        .map((u) => u.email)
        .sort(),
    ).toEqual(
      [
        'admin',
        'staff',
        'official',
        'inspector',
        'finance',
        'records',
        'reviewer',
        'board',
        'fire',
        'works',
        'pb.member',
        'zba.member',
        'concom.member',
        'applicant',
        'contractor',
      ]
        .map((n) => `${n}@alderpond.example`)
        .sort(),
    )
  })

  it('seeds 36 imported parcels, 24 board scenario parcels, two placeholder children, and one retired parent', async () => {
    const all = await handle.db.select().from(parcels)
    expect(all).toHaveLength(62)
    expect(all.filter((p) => p.status === 'retired')).toHaveLength(1)
    expect(all.filter((p) => p.geom === null)).toHaveLength(2)
  })

  it('seeded staff parcel page and public parcel page render with no unknown fields for parcel 007001000000', async () => {
    const staff = await handle.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.email, 'staff@alderpond.example'),
    })
    const actor = await loadActor(handle.db, staff?.id ?? '', signal)
    const alias = await handle.db.query.parcelAliases.findFirst({
      where: (a, { eq }) => eq(a.value, '007001000000'),
    })
    const id = alias?.parcelId ?? ''
    const view = await getStaffParcelView(handle.db, actor!, id, new Date(), signal)
    if (!view.ok) throw new Error('staff view')
    for (const field of [
      view.value.siteAddress,
      view.value.owner,
      view.value.mailingAddress,
      view.value.areaAcres,
      view.value.geometry,
    ]) {
      expect(field.state).toBe('known')
    }
    const pub = await getPublicParcelView(handle.db, id, new Date(), signal)
    if (!pub.ok) throw new Error('public view')
    for (const field of [pub.value.siteAddress, pub.value.owner, pub.value.areaAcres]) {
      expect(field.state).toBe('known')
    }
  })

  it('seeded overrides view has one applied row', async () => {
    const rows = await listAliasOverrides(handle.db, new Date(), signal)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'applied', reason: 'Folder label uses old map number' })
  })

  it('seeded unresolved queue holds the demo record and the unmapped legacy folder', async () => {
    const rows = await listUnresolvedLinks(handle.db, signal)
    expect(rows.map((r) => r.rawRefValue).sort()).toEqual(['008099000000', '009099000000000'])
  })

  it('seeded exception queue holds one open owner change per layer', async () => {
    const rows = await handle.db.select().from(importExceptions)
    expect(rows.map((r) => [r.layerKey, r.kind, r.status]).sort()).toEqual([
      ['cama', 'owner_changed', 'open'],
      ['parcels', 'owner_changed', 'open'],
    ])
  })

  it('seed twice leaves identical row counts', async () => {
    const before = await counts()
    await seedDemo(handle.db, signal, SEED_DEPS)
    const report = await seedDemo(handle.db, signal, SEED_DEPS)
    expect(await counts()).toEqual(before)
    expect(report.usersCreated).toBe(0)
    expect(before.applications).toBe(25)
    expect(before.inspections).toBeGreaterThan(5)
    expect(before.certificates).toBe(1)
    expect(before.config_versions).toBeGreaterThan(30)
    expect(before.town_sections).toBe(9)
  })

  it('no seeded application is issued, decided, or completed before it was received', async () => {
    const backwards = await handle.db.execute<{ number: string }>(sql`
      select number from applications
      where received_date is not null
        and (issued_on < received_date or decided_on < received_date or completed_date < received_date)
      order by number`)
    expect(backwards.rows.map((r) => r.number)).toEqual([])
  })

  it('every seeded application waiting for staff was received no later than the real current date', async () => {
    const future = await handle.db.execute<{ number: string }>(sql`
      select number || ' ' || received_date::text as number from applications
      where state in ('submitted', 'under_review') and received_date > current_date
      order by number`)
    expect(future.rows.map((r) => r.number)).toEqual([])
  })

  it('seeds the four starters and the permit scenarios', async () => {
    const rows = await handle.db.select().from(applications).orderBy(applications.number)
    const byState = Object.fromEntries(rows.map((r) => [r.number, r.state]))
    expect(Object.values(byState).sort()).toEqual([
      'closed',
      'decided',
      'decided',
      'denied',
      'expired',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'issued',
      'submitted',
      'submitted',
      'submitted',
      'submitted',
      'submitted',
      'under_review',
      'under_review',
      'under_review',
      'under_review',
      'under_review',
    ])
    expect(Object.keys(byState).filter((n) => n.startsWith('EL-'))).toHaveLength(6)
  })

  it('seeds one fee waiver, one renewal, one permit appeal, and an open comment period', async () => {
    const overrides = (await listFeeOverrides(handle.db, signal)).filter(
      (o) => !o.reason.startsWith('Paid in prior system'),
    )
    expect(overrides.map((o) => [o.kind, o.status])).toEqual([['waive', 'applied']])
    const adjustments = await listClockAdjustments(handle.db, signal)
    expect(adjustments.map((a) => [a.kind, a.status])).toEqual([['renewal', 'applied']])
    const appealCases = await handle.db.select().from(appeals)
    expect(appealCases.map((a) => a.lifecycleKey).sort()).toEqual([
      'nh.board_appeal',
      'nh.order_appeal',
      'nh.rehearing',
    ])
    const held = await handle.db
      .select({ holdKind: caseHolds.holdKind })
      .from(caseHolds)
      .where(isNull(caseHolds.releasedOn))
    expect(held.map((h) => h.holdKind)).toEqual(['nh.appeal_suspension'])
    const comment = (await handle.db.select().from(clocks)).filter(
      (c) => c.ruleKey === 'nh.bp.regional_impact_comment' && c.status === 'running',
    )
    expect(comment).toHaveLength(1)
    expect((comment[0]?.currentDue ?? '') > '2026-11-04').toBe(true)
  })

  it('seeded application page renders every clock with a non-empty consequence', async () => {
    const staff = await handle.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.email, 'staff@alderpond.example'),
    })
    const actor = await loadActor(handle.db, staff?.id ?? '', signal)
    const apps = await handle.db.select().from(applications)
    let seen = 0
    for (const app of apps) {
      const view = await getStaffApplicationView(
        handle.db,
        actor!,
        app.id,
        DEMO_SEED_INSTANT,
        signal,
      )
      for (const clock of view?.clocks ?? []) {
        seen += 1
        expect(clock.consequence.length).toBeGreaterThan(0)
        expect(clock.countingMethod.length).toBeGreaterThan(0)
      }
    }
    expect(seen).toBeGreaterThanOrEqual(5)
  })

  it('every seeded building permit shows the code edition panel data once decided', async () => {
    const records = await handle.db.select().from(codeEditionRecords)
    expect(records.length).toBeGreaterThanOrEqual(2)
    expect(records.every((r) => r.editionKey === 'nh.edition.2024_07_01')).toBe(true)
  })
})
