import { describe, expect, it } from 'vitest'
import { KY_PACK } from './index'

const HEARING_KEYS = [
  'ky.map_amendment',
  'ky.boa_variance',
  'ky.boa_conditional_use',
  'ky.boa_admin_appeal',
  'ky.plat_preliminary',
  'ky.plat_final',
]

describe('Kentucky classifications that hold a noticed hearing', () => {
  it('record the hearing as held only on its noticed date', () => {
    const keys = KY_PACK.manifest.classifications
      .filter((c) => c.hearingHeldOnNoticedDate === true)
      .map((c) => c.key)
    expect(keys.sort()).toEqual([...HEARING_KEYS].sort())
  })

  it('certify the recipients a determination makes required, on conditional use', () => {
    const keys = KY_PACK.manifest.classifications
      .filter((c) => c.certifyConditionalRecipients === true)
      .map((c) => c.key)
    expect(keys).toEqual(['ky.boa_conditional_use'])
  })
})
