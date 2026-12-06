import { afterEach, beforeEach, vi } from 'vitest'

export const LATE_CLOCK = new Date('2028-01-03T16:00:00Z')

export function useLateClock(): void {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(LATE_CLOCK)
  })
  afterEach(() => {
    vi.useRealTimers()
  })
}
