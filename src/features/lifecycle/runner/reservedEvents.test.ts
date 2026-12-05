import { describe, expect, it } from 'vitest'
import { reservedEventsFor } from './reservedEvents'

describe('reserved events', () => {
  it.each([
    [null, 'intake', []],
    ['intake', 'open', ['completed']],
    ['open', 'closed_approved', ['decided']],
    ['decided', 'closed_approved', []],
    ['intake', 'closed_denied', ['completed', 'decided']],
    ['decided', 'active', ['issued']],
    ['closed_approved', 'open', []],
  ] as const)('emits reserved events from %s to %s', (from, to, expected) =>
    expect(reservedEventsFor(from, to)).toEqual(expected))
})
