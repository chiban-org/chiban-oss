import { describe, expect, it } from 'vitest'
import { EFFECT_PARAMS } from './params'

const extension = {
  type: 'adjust_clock',
  clock: 'xx.sr.decision',
  kind: 'extension',
  days: 14,
  reason: 'Board extension',
}

describe('effect params', () => {
  it('accepts a valid adjustment', () =>
    expect(EFFECT_PARAMS.adjust_clock.safeParse(extension).success).toBe(true))

  it('refuses an unknown kind and an oversize span', () => {
    expect(EFFECT_PARAMS.adjust_clock.safeParse({ ...extension, kind: 'waiver' }).success).toBe(
      false,
    )
    expect(EFFECT_PARAMS.adjust_clock.safeParse({ ...extension, days: 366 }).success).toBe(false)
  })

  it('refuses a malformed event key', () =>
    expect(
      EFFECT_PARAMS.emit_on_parent.safeParse({ type: 'emit_on_parent', event: 'Bad Key' }).success,
    ).toBe(false))
})
