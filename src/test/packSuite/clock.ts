import { afterAll, beforeAll, beforeEach, vi } from 'vitest'
import type { CivilDate } from '@/types/civilDate'

export const SUITE_START = new Date('2026-10-01T16:00:00Z')

export function useSuiteClock(): void {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: SUITE_START })
  })
  beforeEach(() => {
    vi.setSystemTime(SUITE_START)
  })
  afterAll(() => {
    vi.useRealTimers()
  })
}

export function atSuiteTime(on: CivilDate): Date {
  const at = new Date(`${on}T16:00:00Z`)
  vi.setSystemTime(at)
  return at
}

export function afterSuiteMeetingStart(on: CivilDate): Date {
  const at = new Date(`${on}T23:30:00Z`)
  vi.setSystemTime(at)
  return at
}
