import { describe, expect, it } from 'vitest'
import { XX_BYLAW, XX_CURATIVE, XX_CURATIVE_LABEL } from '@/test/packs/xx/townCase'
import { townLifecycleLabel } from './townCases'

describe('the name of a kind of town case', () => {
  it('is the lifecycle label', () => {
    expect(townLifecycleLabel(XX_CURATIVE)).toBe(XX_CURATIVE_LABEL)
  })

  it('falls back to the first move out of the initial state', () => {
    expect(townLifecycleLabel({ ...XX_BYLAW, label: undefined })).toBe('Publish the bylaw notice')
  })
})
