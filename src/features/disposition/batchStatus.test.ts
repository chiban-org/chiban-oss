import { describe, expect, it } from 'vitest'
import { BATCH_CHIP } from '@/features/disposition/batchStatus'

describe('batch status', () => {
  it('shows only a carried out batch as passed', () => {
    const passed = Object.entries(BATCH_CHIP).filter(([, chip]) => chip === 'passed')
    expect(passed).toEqual([['executed', 'passed']])
  })
})
