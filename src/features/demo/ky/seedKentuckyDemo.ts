import { like } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { projects } from '@/db/schema'
import { seedLarkhavenBoardSetup } from '@/features/demo/ky/larkhavenBoards'
import {
  designateLarkhavenOfficer,
  seedLarkhavenRecordsRequest,
  seedLarkhavenTallGrass,
} from '@/features/demo/ky/larkhavenCases'
import { seedLarkhavenConfig } from '@/features/demo/ky/larkhavenConfig'
import { day, larkhavenContext } from '@/features/demo/ky/larkhavenContext'
import { seedLarkhavenRezonings } from '@/features/demo/ky/larkhavenMapAmendments'
import { seedLarkhavenParcels } from '@/features/demo/ky/larkhavenParcels'
import {
  seedLarkhavenCommercialPermit,
  seedLarkhavenConditionalUse,
  seedLarkhavenSingleFamily,
} from '@/features/demo/ky/larkhavenPermits'
import { seedLarkhavenBase } from '@/features/demo/ky/larkhavenTown'
import { runDailyJobsAsOf } from '@/features/demo/seedDailyJobs'
import type { SeedDemoDeps, SeedReport } from '@/features/demo/seedDemo'
import { TITLE_PREFIX } from '@/features/demo/seedPermitSupport'
import { getObjectStore } from '@/features/storage/objectStore'
import { townToday } from '@/features/town/today'

async function alreadySeeded(db: Db): Promise<boolean> {
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(like(projects.title, `${TITLE_PREFIX}%`))
    .limit(1)
  return rows.length > 0
}

async function seedStories(db: Db, signal: AbortSignal, deps: SeedDemoDeps): Promise<void> {
  const now = deps.now ?? new Date()
  const today = await townToday(db, now, signal)
  const store = deps.operations?.store ?? deps.records?.store ?? getObjectStore()
  const ctx = await larkhavenContext(db, { signal, store, now, today })
  await seedLarkhavenConfig(
    db,
    ctx.cast.admin,
    { layersConfirmedOn: day(ctx, -60), fineEffectiveFrom: day(ctx, -400) },
    signal,
  )
  await seedLarkhavenParcels(db, ctx.cast.staff, signal)
  await designateLarkhavenOfficer(ctx)
  await seedLarkhavenBoardSetup(ctx)
  await seedLarkhavenRezonings(ctx)
  await seedLarkhavenConditionalUse(ctx)
  await seedLarkhavenCommercialPermit(ctx)
  await seedLarkhavenSingleFamily(ctx)
  await seedLarkhavenTallGrass(ctx)
  await seedLarkhavenRecordsRequest(ctx)
  await runDailyJobsAsOf(db, today, signal)
}

export async function seedKentuckyDemo(
  db: Db,
  signal: AbortSignal,
  deps: SeedDemoDeps = {},
): Promise<SeedReport> {
  signal.throwIfAborted()
  const base = await seedLarkhavenBase(db, signal)
  const seeded = !(await alreadySeeded(db))
  if (seeded) await seedStories(db, signal, deps)
  return {
    ...base,
    townProfileSeeded: seeded,
    parcelsSeeded: seeded,
    permitsSeeded: seeded,
    paymentsSeeded: false,
    recordsSeeded: seeded,
    inspectionsSeeded: seeded,
    operationsSeeded: false,
    boardsSeeded: seeded,
    enforcementSeeded: seeded,
    coverageSeeded: false,
    overlay: null,
  }
}
