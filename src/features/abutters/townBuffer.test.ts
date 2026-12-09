import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import { bufferWithinMax, effectiveBufferFt } from '@/features/abutters/townBuffer'
import type { AbutterParams } from '@/features/packs/schema'
import { packAbutterParams } from '@/test/packData'

const WITH_BUFFER: AbutterParams = {
  ...packAbutterParams(NH_PACK, 'nh.abutters.adjacency_projection'),
  townBuffer: { defaultFt: 300, maxFt: 500 },
}
const WITHOUT_DEFAULT: AbutterParams = {
  ...packAbutterParams(NH_PACK, 'nh.abutters.adjacency_projection'),
  townBuffer: { defaultFt: null, maxFt: 500 },
}

describe('effectiveBufferFt', () => {
  it('is null when the pack has no town buffer, whatever the town set', () => {
    expect(
      effectiveBufferFt(250, packAbutterParams(NH_PACK, 'nh.abutters.adjacency_projection')),
    ).toBeNull()
    expect(
      effectiveBufferFt(undefined, packAbutterParams(NH_PACK, 'nh.abutters.adjacency_projection')),
    ).toBeNull()
  })

  it('uses the town value, then the pack default, then null', () => {
    expect(effectiveBufferFt(250, WITH_BUFFER)).toBe(250)
    expect(effectiveBufferFt(null, WITH_BUFFER)).toBe(300)
    expect(effectiveBufferFt(undefined, WITH_BUFFER)).toBe(300)
    expect(effectiveBufferFt(null, WITHOUT_DEFAULT)).toBeNull()
  })
})

describe('bufferWithinMax', () => {
  it('accepts values up to the maximum and refuses above it', () => {
    expect(bufferWithinMax(500, WITH_BUFFER)).toBe(true)
    expect(bufferWithinMax(501, WITH_BUFFER)).toBe(false)
  })

  it('refuses any value when the pack has no town buffer', () => {
    expect(bufferWithinMax(1, packAbutterParams(NH_PACK, 'nh.abutters.adjacency_projection'))).toBe(
      false,
    )
  })
})
