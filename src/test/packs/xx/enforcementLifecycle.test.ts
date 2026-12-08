import { describe, expect, it } from 'vitest'
import { manifestIssues } from '@/test/caseLifecycleEdges'
import { XX_CITATION } from './citation'
import { XX_PACK } from './index'

describe('the xx enforcement case lifecycle', () => {
  it('keeps the base manifest valid', () => expect(manifestIssues(XX_PACK.manifest)).toEqual([]))

  it('takes the reopen move on the citation variant', () =>
    expect(
      (XX_CITATION.manifest.lifecycles ?? []).flatMap((l) =>
        l.caseKind === 'enforcement_case' ? l.transitions.map((t) => t.key) : [],
      ),
    ).toContain('reopen'))

  it('keeps the citation variant valid', () =>
    expect(manifestIssues(XX_CITATION.manifest)).toEqual([]))
})
