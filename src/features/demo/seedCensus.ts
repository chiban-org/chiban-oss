import { isNotNull } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applications } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { classifyForCensus } from '@/features/census/classify'
import { suggestCensus } from '@/features/census/suggest'
import { must } from '@/features/demo/seedPermitSupport'
import type { RtkSeedContext } from '@/features/demo/seedRtk'
import { isBuildingPermit } from '@/features/packs/roles'

export async function classifyDemoPermit(
  db: Db,
  staff: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<void> {
  const context = await loadApplicationContext(db, applicationId, signal)
  if (context === null || !isBuildingPermit(context.typeBody.classification)) return
  const suggestion = suggestCensus(
    {
      workType: typeof context.values.work_type === 'string' ? context.values.work_type : null,
      classification: context.facts.classification,
      dwellingUnits: context.facts.dwellingUnits,
    },
    context.values,
  )
  must(
    await classifyForCensus(
      db,
      staff,
      {
        applicationId,
        ...(suggestion ?? {
          category: 'excluded',
          excludedReason: 'addition_or_alteration',
          phase: 'whole_building',
          buildings: 0,
          housingUnits: 0,
          valuationDollars: 0,
        }),
      },
      signal,
    ),
    'classify a demo building permit for the Census report',
  )
}

export async function seedCensusDemo(ctx: RtkSeedContext): Promise<void> {
  const issued = await ctx.db
    .select({ id: applications.id })
    .from(applications)
    .where(isNotNull(applications.issuedOn))
  for (const row of issued) {
    await classifyDemoPermit(ctx.db, ctx.staff, row.id, ctx.signal)
  }
}
