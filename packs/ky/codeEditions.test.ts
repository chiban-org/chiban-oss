import { describe, expect, it } from 'vitest'
import { editionsInForce, resolveCodeEdition } from '@/features/building/codeEdition'
import { PackManifestSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from './index'

const KY_CODE_EDITIONS = KY_PACK.manifest.codeEditions
const KY_KBC_EDITION_KEY = 'ky.kbc_2018_4'
const KY_KRC_EDITION_KEY = 'ky.krc_2018_3'

const RECEIVED = '2027-03-10' as CivilDate

function editionFor(classification: string, table = KY_CODE_EDITIONS): string | null {
  const resolved = resolveCodeEdition(table, RECEIVED, undefined, classification)
  return resolved.ok ? resolved.value.editionKey : null
}

describe('Kentucky code editions by permit', () => {
  it('resolves a commercial permit to the Kentucky Building Code in either table order', () => {
    expect(editionFor('ky.bp_commercial')).toBe(KY_KBC_EDITION_KEY)
    expect(editionFor('ky.bp_commercial', [...KY_CODE_EDITIONS].reverse())).toBe(KY_KBC_EDITION_KEY)
  })

  it('resolves a single-family permit to the Kentucky Residential Code in either table order', () => {
    expect(editionFor('ky.bp_single_family')).toBe(KY_KRC_EDITION_KEY)
    expect(editionFor('ky.bp_single_family', [...KY_CODE_EDITIONS].reverse())).toBe(
      KY_KRC_EDITION_KEY,
    )
  })
})

describe('Kentucky code editions with no permit', () => {
  it('lists both codes in force in either table order', () => {
    const keys = (table = KY_CODE_EDITIONS) =>
      editionsInForce(table, RECEIVED)
        .map((e) => e.editionKey)
        .sort()
    expect(keys()).toEqual([KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY])
    expect(keys([...KY_CODE_EDITIONS].reverse())).toEqual([KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY])
  })

  it('lists nothing before either code took effect', () => {
    expect(editionsInForce(KY_CODE_EDITIONS, '2024-12-02' as CivilDate)).toEqual([])
  })
})

describe('Kentucky code edition scope', () => {
  it('refuses an edition scoped to a classification the pack does not declare', () => {
    const codeEditions = KY_CODE_EDITIONS.map((e) =>
      e.key === KY_KBC_EDITION_KEY ? { ...e, classifications: ['ky.unknown_permit'] } : e,
    )
    expect(
      PackManifestSchema.safeParse({ ...KY_PACK.manifest, codeEditions }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      `code edition ${KY_KBC_EDITION_KEY} names classification ky.unknown_permit, which the pack does not declare`,
    )
  })
})
