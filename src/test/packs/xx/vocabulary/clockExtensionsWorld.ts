import type { Db } from '@/db/client'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { boardIdOf, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import type { LifecycleWorld } from '@/test/lifecycleFixtures'
import { XX_SR_CLASSIFICATION_KEY, XX_SR_TYPE, XX_SR_TYPE_KEY } from '@/test/packs/xx/lifecycle'

export async function setupExtensionWorld(db: Db, pack: StatePack): Promise<LifecycleWorld> {
  setActivePackForTest(pack)
  const world = await setupBoardWorld(db, { pack, classificationKey: XX_SR_CLASSIFICATION_KEY })
  const classification = pack.manifest.classifications.find(
    (c) => c.key === XX_SR_CLASSIFICATION_KEY,
  )
  await saveAndPublish(db, world.admin, 'application_type', XX_SR_TYPE_KEY, {
    ...XX_SR_TYPE,
    bindings: classification?.mandatoryRuleKeys ?? XX_SR_TYPE.bindings,
  })
  return {
    ...world,
    landBoardId: await boardIdOf(db, 'land_board'),
    reviewPanelId: await boardIdOf(db, 'review_panel'),
  }
}
