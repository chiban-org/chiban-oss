import { describe, expect, it } from 'vitest'
import { issuesOf, loadStatePack } from './statePackFiles.fixtures'

describe('the state packs as the generator loads them', () => {
  it.each(['nh', 'me', 'ky'] as const)('%s loads', async (id) =>
    expect(issuesOf(await loadStatePack(id))).toEqual([]))

  it('refuses abutter params missing the key the strategy reads', async () =>
    expect(
      issuesOf(
        await loadStatePack('nh', {
          'abutters/params.yaml': (t) =>
            t.replace('key: nh.abutters.adjacency_projection', 'key: nh.abutters.typo'),
        }),
      ),
    ).toEqual([
      expect.stringMatching(
        /^packs\/nh\/abutters\/params\.yaml:\d+:\d+ manifest\.abutterParams: no abutter params nh\.abutters\.adjacency_projection$/,
      ),
    ]))
})
