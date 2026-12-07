import { describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { selectRoute } from '@/features/appeals/routes'
import type { AppealNodeKind } from '@/features/packs/schema'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'

interface Query {
  node: AppealNodeKind
  moveKey?: string
  classification?: string
  outcome?: 'granted' | 'denied'
  linkedComponent?: boolean
}

function choose(q: Query) {
  return selectRoute(
    XX_APPEAL_CASES,
    { node: q.node, moveKey: q.moveKey ?? null, classification: q.classification ?? null },
    {
      outcome: q.outcome ?? null,
      linkedComponent: q.linkedComponent ?? false,
      finalReviewBoard: null,
      significant: null,
    },
  )
}

function pick(q: Query) {
  const chosen = choose(q)
  if (!chosen.ok) throw new AppError(ErrorIds.DB_INVARIANT, chosen.error)
  return chosen.value
}

function pickOrError(q: Query): string {
  const chosen = choose(q)
  return chosen.ok ? chosen.value.key : chosen.error
}

describe('choosing an appeal route from pack data', () => {
  it('prefers a transition route over a node route for the same move', () =>
    expect(pick({ node: 'administrative_decision', moveKey: 'issue' }).key).toBe(
      'xx.issuance_appeal',
    ))

  it('falls back to the node route for another move', () =>
    expect(pick({ node: 'administrative_decision', moveKey: 'refuse_at_intake' }).key).toBe(
      'xx.admin_to_board',
    ))

  it('excludes a classification the route lists', () =>
    expect(pickOrError({ node: 'administrative_decision', classification: 'xx.excluded' })).toBe(
      'route_not_allowed',
    ))

  it('keeps the most specific when', () =>
    expect(pick({ node: 'rehearing_outcome', outcome: 'denied', linkedComponent: true }).key).toBe(
      'xx.pb_court_after_zba',
    ))
})
