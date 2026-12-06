import type { Db } from '@/db/client'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type BoardWorld, boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { XX_APP_LIFECYCLES } from '@/test/packs/xx/appLifecycles'

export interface AppLifecycleWorld extends BoardWorld {
  reviewPanelId: string
}

export async function setupAppLifecycleWorld(
  db: Db,
  pack: StatePack = XX_APP_LIFECYCLES,
): Promise<AppLifecycleWorld> {
  setActivePackForTest(pack)
  const bindings =
    pack.manifest.classifications.find((c) => c.key === 'xx.building_permit')?.mandatoryRuleKeys ??
    []
  const world = await setupBoardWorld(db, {
    pack,
    classificationKey: 'xx.board_variance',
    buildingType: { classification: 'xx.building_permit', bindings },
  })
  return { ...world, reviewPanelId: await boardIdOf(db, 'review_panel') }
}
