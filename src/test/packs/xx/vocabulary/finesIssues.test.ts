import { describe, expect, it } from 'vitest'
import type { Lifecycle, LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { RECORD_LIEN, XX_LIEN_PACK } from './finesLien'
import { REDUCE_FINE_VOTE } from './finesPack'
import { issuesOf } from './helpers'

const manifest = XX_LIEN_PACK.manifest
const AT = 'Lifecycle xx.enforcement@1'

function withMove(key: string, patch: Partial<LifecycleTransition>): PackManifest {
  const change = (l: Lifecycle): Lifecycle =>
    l.key === 'xx.enforcement'
      ? { ...l, transitions: l.transitions.map((t) => (t.key === key ? { ...t, ...patch } : t)) }
      : l
  return { ...manifest, lifecycles: (manifest.lifecycles ?? []).map(change) }
}

describe('fine and lien moves in a pack', () => {
  it('accepts the fixture pack', () => expect(issuesOf(manifest)).toEqual([]))

  it('refuses a reduced fine read from a field that is not money', () =>
    expect(
      issuesOf(
        withMove('reduce_fine_vote', { effects: [{ type: 'reduce_fine', toField: 'motion' }] }),
      ),
    ).toEqual([
      `${AT} move reduce_fine_vote reads the reduced fine from motion, which is not a money field of the move.`,
    ]))

  it('refuses a lien on a lifecycle that is not a recorded instrument', () =>
    expect(
      issuesOf(
        withMove('record_lien', {
          effects: [
            { ...RECORD_LIEN.effects?.[0], type: 'record_instrument', lifecycle: 'xx.order' },
          ],
        }),
      ),
    ).toEqual([
      `${AT} move record_lien records on lifecycle xx.order, which is not a recorded instrument lifecycle of the pack.`,
    ]))

  it('refuses a lien linked by a link kind that does not join it to the case', () =>
    expect(
      issuesOf(
        withMove('record_lien', {
          effects: [
            { ...RECORD_LIEN.effects?.[0], type: 'record_instrument', link: 'xx.order_of' },
          ],
        }),
      ),
    ).toEqual([
      `${AT} move record_lien links by xx.order_of, which is not a link kind from a recorded instrument to this case.`,
    ]))

  it('refuses a lien amount read from a field that is not money', () =>
    expect(
      issuesOf(
        withMove('record_lien', {
          effects: [
            { ...RECORD_LIEN.effects?.[0], type: 'record_instrument', amount: { field: 'book' } },
          ],
        }),
      ),
    ).toEqual([
      `${AT} move record_lien reads the amount from book, which is not a money field of the move.`,
    ]))

  it('refuses a fine reduction off an enforcement case', () => {
    const lifecycles = (manifest.lifecycles ?? []).map((l) =>
      l.key === 'xx.lien' ? { ...l, transitions: [...l.transitions, REDUCE_FINE_VOTE] } : l,
    )
    expect(issuesOf({ ...manifest, lifecycles })).toContain(
      'Lifecycle xx.lien@1 move reduce_fine_vote reduces a fine off an enforcement case.',
    )
  })
})
