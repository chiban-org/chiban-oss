import { describe, expect, it } from 'vitest'
import { XX_PERMIT_LIFECYCLE } from '@/test/packs/xx/permitLifecycle'
import { lifecyclePath, lifecyclePathThrough } from './lifecyclePath'

const keysOf = (target: string, direct: boolean) =>
  lifecyclePath(XX_PERMIT_LIFECYCLE, target, { 'xx.direct_issue': direct })?.map(
    (s) => s.transition.key,
  )

describe('the cutover path through a lifecycle', () => {
  it('walks a permit to issued through the decision', () =>
    expect(keysOf('issued', false)).toEqual(['complete', 'decide', 'issue']))

  it('takes the counter issue when the switch is on', () =>
    expect(keysOf('issued', true)).toEqual(['issue_at_counter']))

  it('breaks a tie by declaration order', () =>
    expect(keysOf('closed', false)).toEqual(['complete', 'decide', 'issue', 'close']))

  it('never walks through an engine-only move', () =>
    expect(lifecyclePath(XX_PERMIT_LIFECYCLE, 'expired', { 'xx.direct_issue': false })).toBeNull())

  it('reaches the target of an outcome map', () =>
    expect(keysOf('decided', false)).toEqual(['complete', 'decide']))

  it('walks through a decision when one is asked for, though the counter issue is on', () =>
    expect(
      lifecyclePathThrough(XX_PERMIT_LIFECYCLE, 'issued', { 'xx.direct_issue': true }, [
        'decided',
      ])?.map((s) => s.transition.key),
    ).toEqual(['complete', 'decide', 'issue']))

  it('finds no path through a state the target cannot follow', () =>
    expect(
      lifecyclePathThrough(XX_PERMIT_LIFECYCLE, 'under_review', { 'xx.direct_issue': true }, [
        'decided',
      ]),
    ).toBeNull())
})
