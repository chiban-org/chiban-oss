import { describe, expect, it } from 'vitest'
import { resolveCodeEdition } from '@/features/building/codeEdition'
import { PackManifestSchema } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { KY_CODE_EDITIONS, KY_KBC_EDITION_KEY, KY_KRC_EDITION_KEY } from './codeEditions'
import { KY_PACK_MANIFEST } from './manifest'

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

describe('Kentucky code edition scope', () => {
  it('refuses an edition scoped to a classification the pack does not declare', () => {
    const codeEditions = KY_CODE_EDITIONS.map((e) =>
      e.key === KY_KBC_EDITION_KEY ? { ...e, classifications: ['ky.unknown_permit'] } : e,
    )
    expect(
      PackManifestSchema.safeParse({ ...KY_PACK_MANIFEST, codeEditions }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      `code edition ${KY_KBC_EDITION_KEY} names classification ky.unknown_permit, which the pack does not declare`,
    )
  })
})
