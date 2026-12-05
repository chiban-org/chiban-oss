import { beforeEach, describe, expect, it } from 'vitest'
import { installLocalTimeProbe, localTimeCalls, resetLocalTimeCalls } from './probe'

installLocalTimeProbe()

describe('local time probe', () => {
  beforeEach(() => {
    resetLocalTimeCalls()
  })

  it('records nothing for instants, UTC readers and zoned formatting', () => {
    const instant = new Date('2027-03-01T12:00:00Z')
    new Date('2027-03-01')
    new Date(Date.UTC(2027, 2, 1))
    instant.getUTCHours()
    instant.toISOString()
    instant.toLocaleDateString('en-US', { timeZone: 'America/New_York' })
    new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' }).format(instant)
    Date.parse('2027-03-01T12:00:00Z')
    expect(localTimeCalls()).toEqual([])
  })

  it('records each way of reading the machine time zone', () => {
    const instant = new Date('2027-03-01T12:00:00Z')
    instant.getHours()
    instant.toLocaleDateString('en-US')
    String(instant)
    new Date(2027, 2, 1)
    new Date('2027-03-01T12:00')
    Date.parse('2027-03-01 12:00')
    new Intl.DateTimeFormat('en-US').format(instant)
    expect(localTimeCalls()).toEqual([
      'Date.getHours',
      'Date.parse(local time)',
      'Date.toLocaleDateString',
      'Date.toString',
      'Intl.DateTimeFormat',
      'new Date(local time)',
    ])
  })

  it('keeps dates, statics and instanceof working', () => {
    const instant = new Date('2027-03-01T12:00:00Z')
    expect(instant).toBeInstanceOf(Date)
    expect(instant.getTime()).toBe(Date.UTC(2027, 2, 1, 12))
    expect(typeof Date.now()).toBe('number')
    expect(new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' })).toBeInstanceOf(
      Intl.DateTimeFormat,
    )
  })
})
