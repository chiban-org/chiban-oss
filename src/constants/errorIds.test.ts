import { describe, expect, it } from 'vitest'
import { ErrorIds } from '@/constants/errorIds'

describe('ErrorIds', () => {
  const values = Object.values(ErrorIds)

  it('has unique values', () => {
    expect(new Set(values).size).toBe(values.length)
  })

  it('matches the registry format', () => {
    for (const v of values) expect(v).toMatch(/^E_[A-Z]{2,5}_\d{3}$/)
  })
})
