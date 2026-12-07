import { describe, expect, it } from 'vitest'
import type { Lifecycle, StatePack } from '@/features/packs/schema'
import {
  coreNamedMismatches,
  RECORDED_EDGES_WITH_DIRECT_ISSUE,
  RECORDED_EDGES_WITHOUT_DIRECT_ISSUE,
  recordedEdges,
} from '@/test/lifecycleParity'
import { XX_PACK } from '@/test/packs/xx'

const touchesSuspended = (edge: readonly [string, string]) => edge.includes('suspended')

describe('recordedEdges', () => {
  it('returns today lists by default', () => {
    expect(recordedEdges(false)).toEqual(RECORDED_EDGES_WITHOUT_DIRECT_ISSUE)
    expect(recordedEdges(true)).toEqual(RECORDED_EDGES_WITH_DIRECT_ISSUE)
  })

  it('returns the same lists when suspension is true', () => {
    expect(recordedEdges(false, { suspension: true })).toEqual(RECORDED_EDGES_WITHOUT_DIRECT_ISSUE)
    expect(recordedEdges(true, { suspension: true })).toEqual(RECORDED_EDGES_WITH_DIRECT_ISSUE)
  })

  it('drops exactly the edges into and out of suspended when suspension is false', () => {
    for (const directIssue of [false, true]) {
      const full = recordedEdges(directIssue)
      const without = recordedEdges(directIssue, { suspension: false })
      expect(without).toEqual(full.filter((edge) => !touchesSuspended(edge)))
      expect(full.filter(touchesSuspended)).toEqual([
        ['issued', 'suspended'],
        ['suspended', 'closed'],
        ['suspended', 'issued'],
      ])
      expect(without).toHaveLength(full.length - 3)
    }
  })
})

function closedAsOther(caseKind: Lifecycle['caseKind']): Lifecycle {
  return {
    key: `xx.closed_${caseKind}`,
    version: 1,
    caseKind,
    initial: 'open',
    states: [
      { key: 'open', label: 'Open', category: 'open' },
      { key: 'closed', label: 'Closed', category: 'closed_other', terminal: true },
    ],
    transitions: [],
  }
}

function withLifecycle(lifecycle: Lifecycle): StatePack {
  const m = XX_PACK.manifest
  return { ...XX_PACK, manifest: { ...m, lifecycles: [...(m.lifecycles ?? []), lifecycle] } }
}

describe('coreNamedMismatches', () => {
  it('lets a lifecycle of another kind declare closed as closed_other', () =>
    expect(coreNamedMismatches(withLifecycle(closedAsOther('records_request')))).toEqual([]))

  it('still flags an application lifecycle that declares closed as closed_other', () =>
    expect(coreNamedMismatches(withLifecycle(closedAsOther('application')))).toEqual([
      'xx.closed_application.closed',
    ]))
})
