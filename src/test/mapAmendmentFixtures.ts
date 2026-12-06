import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, parcels } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { createBoard } from '@/features/boards/boardAdmin'
import type { StatePack } from '@/features/packs/schema'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { XX_MAP_AMENDMENT } from '@/test/packs/xx/mapAmendment'
import { XX_MA_TYPE, XX_MA_TYPE_KEY } from '@/test/packs/xx/mapAmendmentRules'

const signal = new AbortController().signal

export async function createCouncil(db: Db, admin: Actor): Promise<{ boardId: string }> {
  const made = await createBoard(
    db,
    admin,
    { kind: 'council', name: 'Vellmora Council', shortName: 'Council' },
    signal,
  )
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `council failed: ${made.error}`)
  return made.value
}

export function mandatoryKeysOf(pack: StatePack, classificationKey: string): string[] {
  return (
    pack.manifest.classifications.find((c) => c.key === classificationKey)?.mandatoryRuleKeys ?? []
  )
}

export interface MapAmendmentWorld extends BoardWorld {
  councilId: string
}

export async function setupMapAmendmentWorld(db: Db): Promise<MapAmendmentWorld> {
  const world = await setupBoardWorld(db, {
    pack: XX_MAP_AMENDMENT,
    classificationKey: 'xx.board_variance',
    buildingType: {
      classification: 'xx.building_permit',
      bindings: mandatoryKeysOf(XX_MAP_AMENDMENT, 'xx.building_permit'),
    },
  })
  await db
    .update(parcels)
    .set({ siteAddress: '14 Orchard Lane' })
    .where(eq(parcels.id, world.parcelId))
  const council = await createCouncil(db, world.admin)
  await saveAndPublish(db, world.admin, 'application_type', XX_MA_TYPE_KEY, {
    ...XX_MA_TYPE,
    bindings: mandatoryKeysOf(XX_MAP_AMENDMENT, XX_MA_TYPE.classification ?? ''),
  })
  return { ...world, councilId: council.boardId }
}

export async function stateOf(
  db: Db,
  applicationId: string,
): Promise<{
  state: string
  stateCategory: string
  substep: string | null
  completedDate: string | null
}> {
  const [row] = await db
    .select({
      state: applications.state,
      stateCategory: applications.stateCategory,
      substep: applications.substep,
      completedDate: applications.completedDate,
    })
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return row
}

export async function decisionRowOf(
  db: Db,
  applicationId: string,
): Promise<{ decidedOn: string | null; closureReason: string | null }> {
  const [row] = await db
    .select({ decidedOn: applications.decidedOn, closureReason: applications.closureReason })
    .from(applications)
    .where(eq(applications.id, applicationId))
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no application')
  return row
}
