import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import type { Lifecycle, PackManifest } from '@/features/packs/schema'
import { lifecycleVersionKeyIssues } from '@/features/packs/schema/lifecycleVersionKeyIssues'
import { XX_HOOK_KEY } from '../hookKeys'
import { issuesOf } from './helpers'
import { WRIT_DECIDES, writPack, XX_WRIT_PACK } from './linksWrit'

const manifest = XX_WRIT_PACK.manifest

function withChildEffect(effect: Record<string, unknown>): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === 'grant_writ' ? { ...t, effects: [{ type: 'decide_parent', ...effect }] } : t,
      ),
    })),
  }
}

describe('decide_parent in a pack', () => {
  it('accepts the writ pack and every real pack', () => {
    expect(issuesOf(manifest)).toEqual([])
    for (const id of ['nh', 'me', 'ky']) expect(issuesOf(packById(id).manifest)).toEqual([])
  })

  it('refuses a parent move that is a body vote', () =>
    expect(
      issuesOf(
        writPack({
          ...WRIT_DECIDES,
          to: { approved: 'granted' },
          action: { type: 'body_vote', outcomes: ['approved'] },
        }).manifest,
      ),
    ).toContain(
      'lifecycle xx.hook@1: transition writ_decides is fired by decide_parent but its step type is body_vote',
    ))

  it('refuses an outcome the parent ruling does not offer', () =>
    expect(
      issuesOf(withChildEffect({ link: 'xx.writ_of', transition: 'writ_decides', outcome: 'x' })),
    ).toContain(
      'lifecycle xx.hook@1: transition writ_decides is fired by decide_parent with outcome x, which it does not offer',
    ))

  it('keeps the decided parent move in a newer parent version', () => {
    const older = (manifest.lifecycles ?? []).find((l) => l.key === XX_HOOK_KEY) as Lifecycle
    const newer = {
      ...older,
      version: 2,
      transitions: older.transitions.filter((t) => t.key !== 'writ_decides'),
    }
    expect(lifecycleVersionKeyIssues([older, newer], manifest)).toEqual([
      'lifecycle xx.hook@2: drops transition writ_decides, which version 1 names in the decide_parent effect of xx.challenge grant_writ',
      'lifecycle xx.hook@2: drops transition writ_decides, which version 1 names in the decide_parent effect of xx.challenge grant_plain_writ',
    ])
  })
})
