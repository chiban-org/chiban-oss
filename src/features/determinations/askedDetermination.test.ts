import { afterEach, describe, expect, it } from 'vitest'
import {
  applicableDeterminationKeys,
  classificationScope,
} from '@/features/determinations/applicable'
import { loadPack } from '@/features/packs/loadPack'
import { setActivePackForTest } from '@/features/packs/registry'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import {
  XX_ASKED_DETERMINATION,
  XX_ASKED_DETERMINATION_KEY,
} from '@/test/packs/xx/askedDetermination'

afterEach(() => setActivePackForTest(null))

function buildingPermitKeys(): string[] {
  const classification = loadPack().classifications.find((c) => c.key === 'xx.building_permit')
  if (classification === undefined) throw new Error('no xx building permit')
  return applicableDeterminationKeys(classificationScope(classification))
}

describe('a determination a classification names', () => {
  it('asks a determination a classification names even with no clock naming it', () => {
    setActivePackForTest(XX_PACK)
    expect(buildingPermitKeys()).not.toContain(XX_ASKED_DETERMINATION_KEY)
    setActivePackForTest(XX_ASKED_DETERMINATION)
    expect(buildingPermitKeys()).toContain(XX_ASKED_DETERMINATION_KEY)
  })

  it('refuses a classification that names an undeclared determination', () => {
    const manifest = {
      ...XX_ASKED_DETERMINATION.manifest,
      classifications: XX_ASKED_DETERMINATION.manifest.classifications.map((c) =>
        c.key === 'xx.building_permit' ? { ...c, determinationKeys: ['xx.not_declared'] } : c,
      ),
    }
    const messages = (PackManifestSchema.safeParse(manifest).error?.issues ?? []).map(
      (i) => i.message,
    )
    expect(messages).toContain(
      'classification xx.building_permit names determination xx.not_declared, which the pack does not declare',
    )
    expect(PackManifestSchema.safeParse(XX_ASKED_DETERMINATION.manifest).success).toBe(true)
  })
})
