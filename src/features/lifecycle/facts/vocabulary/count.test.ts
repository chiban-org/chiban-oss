import { describe, expect, it } from 'vitest'
import type { FactCondition, Lifecycle } from '@/features/packs/schema'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import {
  XX_COUNTED_KEY,
  XX_COUNTED_LIFECYCLE,
  XX_COUNTED_PACK,
} from '@/test/packs/xx/vocabulary/otherCasesCount'
import { countText } from './count'

function withHoldWhen(when: unknown) {
  const lifecycle: Lifecycle = {
    ...XX_COUNTED_LIFECYCLE,
    transitions: XX_COUNTED_LIFECYCLE.transitions.map((t) =>
      t.key === 'hold_hearing' ? { ...t, when: when as FactCondition } : t,
    ),
  }
  const manifest = XX_COUNTED_PACK.manifest
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => (l.key === XX_COUNTED_KEY ? lifecycle : l)),
  }
}

const HEARINGS = { fact: 'count', of: { stepType: 'hearing' }, scope: 'case_and_links' }

describe('count facts in a pack', () => {
  it('parses the counted hearing pack with no issue', () => {
    expect(issuesOf(XX_COUNTED_PACK.manifest)).toEqual([])
  })

  it('refuses a count with no bound', () => {
    expect(issuesOf(withHoldWhen(HEARINGS))).toContain('a count needs gte or lte')
  })

  it('refuses links on a count scoped to the case', () => {
    const when = { ...HEARINGS, scope: 'case', links: ['xx.heard_with'], lte: 3 }
    expect(issuesOf(withHoldWhen(when))).toContain(
      'a count names links only with scope case_and_links',
    )
  })

  it('refuses an undeclared event, an unused step type and an undeclared link', () => {
    const when = [
      { fact: 'count', of: { event: 'xx.never_declared' }, scope: 'case', gte: 1 },
      { ...HEARINGS, of: { stepType: 'referral' }, lte: 3 },
      { ...HEARINGS, links: ['xx.no_such_link'], lte: 3 },
    ]
    expect(issuesOf(withHoldWhen(when))).toEqual(
      expect.arrayContaining([
        'a fact over other cases names event xx.never_declared, which the pack does not declare',
        'count names step type referral, which no lifecycle move uses',
        'count names link xx.no_such_link, which the pack does not declare',
      ]),
    )
  })

  it('words a count with both bounds and named links', () => {
    expect(
      countText({ ...HEARINGS, links: ['xx.heard_with'], gte: 1, lte: 3 } as Parameters<
        typeof countText
      >[0]),
    ).toBe(
      'between 1 and 3 hearing moves on the case and the cases it is linked to by xx.heard_with',
    )
  })
})
