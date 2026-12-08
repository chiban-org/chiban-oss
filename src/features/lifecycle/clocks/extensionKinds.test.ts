import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'
import { XX_COUNTING } from '@/test/packs/xx/calendar'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_CALENDAR } from '@/test/packs/xx/permitReview'
import {
  XX_EXTENSION_CITATION,
  XX_EXTENSION_KINDS,
  XX_EXTENSION_MOVES,
} from '@/test/packs/xx/vocabulary/clockExtensions'
import { issuesOf, withRuleField } from '@/test/packs/xx/vocabulary/helpers'
import type { CivilDate } from '@/types/civilDate'
import { extendedDue, extensionProblem } from './extensionKinds'

const d = (s: string) => s as CivilDate
const CITE = XX_EXTENSION_CITATION
const xxCalendar = XX_CALENDAR.current

describe('the packs this module reads', () => {
  it('parses the xx lifecycle and the extension variant', () => {
    expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([])
    expect(issuesOf(XX_PACK.manifest)).toEqual([])
    expect(issuesOf(XX_EXTENSION_KINDS.manifest)).toEqual([])
  })
  it.each(['nh', 'me', 'ky'])('adds no issue to %s', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))
})

describe('extension kinds', () => {
  const board = {
    key: 'board_good_cause',
    label: 'Board',
    actors: ['land_board'],
    cap: { count: 1 },
    citation: CITE,
  }
  const applicant = {
    key: 'applicant_request',
    label: 'Applicant',
    actors: ['applicant'],
    cap: { totalDays: 215 },
    citation: CITE,
  }
  it('caps each kind on its own', () => {
    expect(extensionProblem(board, [], { days: 30, actor: 'land_board' })).toBeNull()
    expect(
      extensionProblem(board, [{ kind: 'board_good_cause', days: 30 }], {
        days: 5,
        actor: 'land_board',
      }),
    ).toBe('extension_cap_exceeded')
    expect(
      extensionProblem(
        applicant,
        [
          { kind: 'board_good_cause', days: 30 },
          { kind: 'applicant_request', days: 198 },
        ],
        { days: 18, actor: 'applicant' },
      ),
    ).toBe('extension_cap_exceeded')
    expect(
      extensionProblem(applicant, [{ kind: 'applicant_request', days: 198 }], {
        days: 17,
        actor: 'applicant',
      }),
    ).toBeNull()
  })
  it('refuses an actor the kind does not list', () =>
    expect(extensionProblem(board, [], { days: 10, actor: 'applicant' })).toBe(
      'extension_actor_refused',
    ))
  it('caps a single extension by its own length and by the longest adjustment', () => {
    const short = { ...board, cap: { perExtensionDays: 20 } }
    expect(extensionProblem(short, [], { days: 21, actor: 'land_board' })).toBe(
      'extension_cap_exceeded',
    )
    const uncapped = { ...board, cap: undefined }
    expect(extensionProblem(uncapped, [], { days: 366, actor: 'land_board' })).toBe(
      'extension_cap_exceeded',
    )
  })
  it('counts business-day extensions over skipped days', () =>
    expect(
      extendedDue(d('2027-03-17'), 10, 'business_days', {
        counting: XX_COUNTING,
        holidays: xxCalendar,
      }),
    ).toBe('2027-03-31'))
  it('adds calendar days without a roll', () =>
    expect(
      extendedDue(d('2027-03-17'), 3, 'days', {
        counting: XX_COUNTING,
        holidays: xxCalendar,
      }),
    ).toBe('2027-03-20'))
})

describe('extension kind issues', () => {
  const kinds = XX_EXTENSION_KINDS.manifest
  it('needs extension allowed on a clock with kinds', () =>
    expect(
      issuesOf(
        withRuleField(kinds, 'xx.sr.decision', {
          extension: { allowed: false, note: 'No extension.' },
        }),
      ),
    ).toContain('Clock xx.sr.decision declares extension kinds but does not allow extension.'))
  it('refuses a move that extends by a kind the clock does not declare', () => {
    const lifecycles = (kinds.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === XX_EXTENSION_MOVES.board
          ? {
              ...t,
              effects: [
                { type: 'extend_clock' as const, clock: 'xx.sr.decision', kind: 'nope', days: 5 },
              ],
            }
          : t,
      ),
    }))
    expect(issuesOf({ ...kinds, lifecycles })).toEqual([
      `Lifecycle xx.review_process@1 move ${XX_EXTENSION_MOVES.board} extends clock xx.sr.decision by kind nope, which the clock does not declare.`,
    ])
  })
  it('refuses a days field the form does not carry as an integer', () => {
    const lifecycles = (kinds.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === XX_EXTENSION_MOVES.board
          ? { ...t, action: { type: 'staff_action' as const } }
          : t,
      ),
    }))
    expect(issuesOf({ ...kinds, lifecycles })).toEqual([
      `Lifecycle xx.review_process@1 move ${XX_EXTENSION_MOVES.board} reads days from extension_days, which is not an integer field of the move.`,
    ])
  })
})
