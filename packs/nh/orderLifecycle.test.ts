import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { Lifecycle } from '@/features/packs/schema'
import { manifestIssues } from '@/test/caseLifecycleEdges'

const LIVE = ['issued', 'served', 'answered', 'filed_with_court', 'motion_filed', 'judgment']
const COURT_TARGETS = ['filed_with_court', 'motion_filed', 'judgment', 'annulled']

const WRITER_EDGES = [
  'ready>issued',
  'ready>withdrawn',
  'issued>served',
  ...['issued', 'served', 'filed_with_court'].map((s) => `${s}>answered`),
  ...LIVE.flatMap((s) => COURT_TARGETS.map((t) => `${s}>${t}`)),
  ...[...LIVE, 'complied', 'withdrawn'].map((s) => `${s}>annulled`),
  ...LIVE.map((s) => `${s}>complied`),
].filter((e) => e.split('>')[0] !== e.split('>')[1])

function edgesOf(lifecycle: Lifecycle): string[] {
  const edges = lifecycle.transitions.flatMap((t) => {
    const targets =
      t.to === undefined ? [] : typeof t.to === 'string' ? [t.to] : Object.values(t.to)
    return [t.from].flat().flatMap((from) => targets.map((to) => `${from}>${to}`))
  })
  return [...new Set(edges.filter((e) => e.split('>')[0] !== e.split('>')[1]))].sort()
}

const ORDER_LIFECYCLES = (NH_PACK.manifest.lifecycles ?? []).filter(
  (l) => l.caseKind === 'enforcement_order',
)

const ISSUED_ORDER_LABELS = {
  issued: 'Issued, not yet served',
  served: 'Served',
  answered: 'Answered',
  filed_with_court: 'Filed with the court clerk',
  motion_filed: 'Motion to enforce filed',
  judgment: 'Judgment entered',
  annulled: 'Annulled',
  withdrawn: 'Withdrawn',
  complied: 'Complied with',
}

describe('the nh order lifecycles', () => {
  it('splits the zoning and building orders', () =>
    expect(ORDER_LIFECYCLES.map((l) => l.key)).toEqual(['nh.zoning_order', 'nh.building_order']))

  it.each(
    ORDER_LIFECYCLES.map((l) => [l.key, l] as const),
  )("keeps today's order labels in %s, with ready in place of draft", (_key, lifecycle) => {
    expect(Object.fromEntries(lifecycle.states.map((s) => [s.key, s.label]))).toEqual({
      ready: 'Ready to issue',
      ...ISSUED_ORDER_LABELS,
    })
  })

  it.each(
    ORDER_LIFECYCLES.map((l) => [l.key, l] as const),
  )("declares the edges today's writers take in %s", (_key, lifecycle) =>
    expect(edgesOf(lifecycle)).toEqual([...new Set(WRITER_EDGES)].sort()))

  it('cites each order statute on its judgment', () =>
    expect(
      ORDER_LIFECYCLES.map(
        (l) => l.transitions.find((t) => t.key === 'enter_judgment')?.citation?.label,
      ),
    ).toEqual(['RSA 676:17-a', 'RSA 155-A:8-b']))

  it('keeps the manifest valid', () => expect(manifestIssues(NH_PACK.manifest)).toEqual([]))
})
