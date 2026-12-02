import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  alertTests,
  applications,
  boardPacketLinks,
  cutoverReconciliations,
  cutoverRows,
  documents,
  documentVersions,
  exportsTable,
  exportTargets,
  gisLayers,
  healthAlerts,
  historicalRecords,
  importExceptions,
  legalHolds,
  migrationBatches,
  reviewComments,
  users,
} from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { loadActor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { listContractorProjects } from '@/features/contractors/dashboard'
import type { ReconciliationReport } from '@/features/cutover/reconcile'
import { type SeedDemoDeps, seedDemo } from '@/features/demo/seedDemo'
import type { MigrationReport } from '@/features/migration/types'
import { getPublicParcelView } from '@/features/parcels/publicParcelView'
import { listPreservationIncomplete } from '@/features/preservation/preserve'
import { makeTestDb, type TestDb } from '@/test/db'
import { demoSeedDeps, useDemoStoryClock } from '@/test/demoSeedDeps'
import { countDemoRows, demoActorOf } from '@/test/demoSeedFixture'

let handle: TestDb
const signal = new AbortController().signal
let SEED_DEPS: SeedDemoDeps

beforeAll(async () => {
  useDemoStoryClock()
  handle = await makeTestDb()
  SEED_DEPS = await demoSeedDeps()
  await seedDemo(handle.db, signal, SEED_DEPS)
})
afterAll(async () => {
  vi.useRealTimers()
  await handle.drop()
})

async function actorOf(local: string): Promise<Actor> {
  return await demoActorOf(handle, local)
}

describe('seeded records', () => {
  it('seeded public parcel page lists two public documents and no private ones', async () => {
    const alias = await handle.db.query.parcelAliases.findFirst({
      where: (a, { eq }) => eq(a.value, '007001000000'),
    })
    const view = await getPublicParcelView(handle.db, alias?.parcelId ?? '', new Date(), signal)
    if (!view.ok) throw new Error('public view')
    const titles = view.value.history.own.filter((r) => r.kind === 'document').map((r) => r.title)
    expect(titles.sort()).toEqual(['Panel schedule', 'Recorded plat', 'Septic approval'])
    expect(titles).not.toContain('Site sketch')
    expect(titles).not.toContain('Scanned letter (unreadable)')
  })

  it('preservation queue loader lists the seeded incomplete document', async () => {
    const staff = await handle.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.email, 'staff@alderpond.example'),
    })
    const actor = (await loadActor(handle.db, staff?.id ?? '', signal)) as Actor
    const queue = await listPreservationIncomplete(handle.db, actor, { limit: 25 }, signal)
    if (!queue.ok) throw new Error('queue')
    expect(queue.value.rows.map((r) => r.title).sort()).toEqual([
      'Scanned letter (unreadable)',
      'locked.pdf',
    ])
  })

  it('seeded contractor dashboard lists two projects', async () => {
    const contractor = await handle.db.query.users.findFirst({
      where: (u, { eq }) => eq(u.email, 'contractor@alderpond.example'),
    })
    const actor = (await loadActor(handle.db, contractor?.id ?? '', signal)) as Actor
    const page = await listContractorProjects(handle.db, actor, { limit: 25 }, signal)
    expect(page.rows).toHaveLength(2)
    expect(page.rows.flatMap((r) => r.applications)).toHaveLength(2)
  })

  it('seeds a reviewer comment, a board comment, a legal hold, a live board link, and a redacted public copy', async () => {
    const roles = await handle.db.select().from(documentVersions)
    expect(roles.filter((v) => v.role === 'public_redacted').length).toBeGreaterThanOrEqual(1)
    expect(await handle.db.select().from(legalHolds)).toHaveLength(1)
    expect(await handle.db.select().from(reviewComments)).toHaveLength(2)
    const links = await handle.db.select().from(boardPacketLinks)
    expect(links).toHaveLength(1)
    expect(links[0]?.revokedAt).toBeNull()
  })
})

describe('seeded exit, reports, and operations data', () => {
  it('seeds one ready business export that the object store holds', async () => {
    const rows = await handle.db.select().from(exportsTable)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'business', status: 'ready' })
    expect(rows[0]?.sizeBytes).toBeGreaterThan(0)
  })

  it('seeds a local_fs export target under the injected directory', async () => {
    const rows = await handle.db.select().from(exportTargets)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'local_fs', isActive: true })
    expect(rows[0]?.settings).toEqual({ root: SEED_DEPS.operations?.exportDir })
  })

  it('seeds a published CAMA mapping with one held owner change', async () => {
    const [layer] = await handle.db.select().from(gisLayers).where(eq(gisLayers.key, 'cama'))
    expect(layer).toMatchObject({ adapter: 'file_cama_csv' })
    expect(layer?.mapping).toMatchObject({ delimiter: ',' })
    const held = await handle.db
      .select()
      .from(importExceptions)
      .where(eq(importExceptions.layerKey, 'cama'))
    expect(held.map((r) => [r.kind, r.status])).toEqual([['owner_changed', 'open']])
  })

  it('seeds three cutover applications and a reconciliation with one missing number', async () => {
    expect(await handle.db.select().from(cutoverRows)).toHaveLength(3)
    const [rec] = await handle.db.select().from(cutoverReconciliations)
    const report = rec?.report as ReconciliationReport
    expect(report.inListAndImported).toHaveLength(3)
    expect(report.inListNotImported).toHaveLength(1)
    expect(report.importedNotInList).toEqual([])
  })

  it('seeds a staged migration batch with one OCR failure and one unresolved folder', async () => {
    const [batch] = await handle.db.select().from(migrationBatches)
    expect(batch?.status).toBe('staged')
    expect(batch?.report).toMatchObject({ ocrFailed: 1, unresolvedParcel: 1 })
    expect((batch?.report as MigrationReport).imported).toBeGreaterThan(0)
  })

  it('seeds two historical records', async () => {
    const rows = await handle.db.select().from(historicalRecords)
    expect(rows).toHaveLength(2)
  })

  it('seeds one firing job_stale alert and one acknowledged email test', async () => {
    const alerts = await handle.db.select().from(healthAlerts)
    expect(alerts.map((a) => [a.kind, a.state])).toEqual([['job_stale', 'firing']])
    const tests = await handle.db.select().from(alertTests)
    expect(tests.map((t) => [t.channel, t.acknowledgedAt !== null])).toEqual([['email', true]])
  })

  it('gives admin export, health, cutover and migration access and staff reports and cutover', async () => {
    const admin = await actorOf('admin')
    const staff = await actorOf('staff')
    for (const cap of [
      'export.download',
      'config.edit',
      'cutover.import',
      'document.manage',
      'parcel.manage',
    ] as const) {
      expect(await hasCapability(handle.db, admin.userId, cap, signal), cap).toBe(true)
    }
    for (const cap of ['report.view', 'cutover.import'] as const) {
      expect(await hasCapability(handle.db, staff.userId, cap, signal), cap).toBe(true)
    }
  })
})
