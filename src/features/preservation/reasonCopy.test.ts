import { describe, expect, it } from 'vitest'
import { preservationReasonLabel } from '@/features/preservation/reasonCopy'

describe('preservationReasonLabel', () => {
  it('gives each known reason key its own sentence, none of them the fallback', () => {
    const labels = [
      'conversion_failed',
      'validation_failed',
      'timeout',
      'ocr_conversion_failed',
      'ocr_timeout',
    ].map(preservationReasonLabel)
    expect(new Set(labels).size).toBe(5)
    expect(labels).not.toContain(preservationReasonLabel(null))
  })

  it('falls back to a generic sentence for an unknown or missing key', () => {
    expect(preservationReasonLabel('weird_new_reason')).toBe('The archival copy could not be made.')
    expect(preservationReasonLabel(null)).toBe('The archival copy could not be made.')
  })
})
