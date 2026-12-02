export type RollForwardScope = 'none' | 'after_filing_windows' | 'every_after_period'
export type BeforeDirectionMove = 'stay' | 'earlier' | 'later'
export type HolidayStatus = 'closed_by_law' | 'office_may_close' | 'legal_holiday'
export type OfficeClosureIntermediate = 'skip' | 'count'

export interface CountingPolicy {
  dayCounting: { citation: string }
  businessDays: { citation: string }
  rollForward: { scope: RollForwardScope; citation: string }
  beforeDirection:
    | { move: 'stay' | 'earlier'; citation: string }
    | { move: 'later'; citation: string; recommendEarlier?: true }
  shortPeriod: { underDays: number | null; citation: string }
  officeClosures?: { intermediate: OfficeClosureIntermediate; citation: string }
}
