import { describe, expect, it } from 'vitest'
import { evaluateCondition } from '@/features/lifecycle/facts/evaluate'
import { PROBE_CONTEXT } from '@/features/packs/probes/factProbes'
import type { FactCondition, Lifecycle } from '@/features/packs/schema'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { OPEN_ON_PARCEL, XX_HISTORY_PACK } from '@/test/packs/xx/vocabulary/otherCasesHistory'
import type { CivilDate } from '@/types/civilDate'
import { keptCandidates } from './history'

function withStartWhen(when: unknown) {
  const manifest = XX_HISTORY_PACK.manifest
  const patch = (l: Lifecycle): Lifecycle => ({
    ...l,
    transitions: l.transitions.map((t) =>
      t.key === 'start_work' ? { ...t, when: when as FactCondition } : t,
    ),
  })
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => (l.key === XX_PERMIT_KEY ? patch(l) : l)),
  }
}

const d = (s: string) => s as CivilDate

describe('history and sum facts in a pack', () => {
  it('parses the history pack with no issue', () => {
    expect(issuesOf(XX_HISTORY_PACK.manifest)).toEqual([])
  })

  it('refuses a window naming both days and months, and a tolerance off an adjacency match', () => {
    const when = [
      { ...OPEN_ON_PARCEL, within: { days: 30, months: 1 } },
      { ...OPEN_ON_PARCEL, toleranceFt: 5 },
    ]
    expect(issuesOf(withStartWhen(when))).toEqual(
      expect.arrayContaining([
        'a window names exactly one of days, months and calendarYear',
        'a history names toleranceFt only when it matches an adjacent parcel',
      ]),
    )
  })

  it('refuses a where event the pack does not declare', () => {
    const when = { ...OPEN_ON_PARCEL, where: { event: 'xx.never_declared' } }
    expect(issuesOf(withStartWhen(when))).toContain(
      'a fact over other cases names event xx.never_declared, which the pack does not declare',
    )
  })

  it('keeps a candidate on either edge of the window and none after the move', () => {
    const on = (s: string) => ({ on: d(s) })
    const kept = keptCandidates(
      [on('2026-02-15'), on('2027-02-15'), on('2027-02-16'), on('2026-02-14')],
      { months: 12 },
      d('2027-02-15'),
    )
    expect(kept.map((c) => c.on)).toEqual(['2026-02-15', '2027-02-15'])
  })

  it('refuses to answer a history the loader did not see', () => {
    expect(() => evaluateCondition(PROBE_CONTEXT, OPEN_ON_PARCEL)).toThrow(
      'The other case facts were not loaded for this fact',
    )
  })
})
