import { describe, expect, it } from 'vitest'
import {
  ACTIVE_DAY_INDEX,
  ACTIVE_HOLIDAY_INDEX,
  isUniqueClash,
} from '@/features/officeClosures/uniqueClash'

const wrapped = (code: string, constraint: string) => ({ cause: { code, constraint } })

describe('isUniqueClash', () => {
  it('recognises the driver error shape for each index', () => {
    expect(isUniqueClash(wrapped('23505', ACTIVE_DAY_INDEX), ACTIVE_DAY_INDEX)).toBe(true)
    expect(isUniqueClash(wrapped('23505', ACTIVE_HOLIDAY_INDEX), ACTIVE_HOLIDAY_INDEX)).toBe(true)
  })

  it('recognises an unwrapped error', () => {
    expect(isUniqueClash({ code: '23505', constraint: ACTIVE_DAY_INDEX }, ACTIVE_DAY_INDEX)).toBe(
      true,
    )
  })

  it('refuses another index, another code and non-errors', () => {
    expect(isUniqueClash(wrapped('23505', 'users_email_key'), ACTIVE_DAY_INDEX)).toBe(false)
    expect(isUniqueClash(wrapped('23505', ACTIVE_HOLIDAY_INDEX), ACTIVE_DAY_INDEX)).toBe(false)
    expect(isUniqueClash(wrapped('23514', ACTIVE_DAY_INDEX), ACTIVE_DAY_INDEX)).toBe(false)
    expect(isUniqueClash(null, ACTIVE_DAY_INDEX)).toBe(false)
    expect(isUniqueClash('boom', ACTIVE_DAY_INDEX)).toBe(false)
  })
})
