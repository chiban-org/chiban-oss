import { describe, expect, it } from 'vitest'
import { manifestIssues } from '@/test/caseLifecycleEdges'
import { XX_CITATION } from './citation'
import { withCaseReopen } from './enforcementLifecycle'
import { XX_PACK } from './index'

describe('the xx enforcement case lifecycle', () => {
  it('keeps the base manifest valid', () => expect(manifestIssues(XX_PACK.manifest)).toEqual([]))

  it('takes the reopen move on the citation variant', () =>
    expect(
      manifestIssues({
        ...XX_CITATION.manifest,
        lifecycles: withCaseReopen(XX_CITATION.manifest.lifecycles ?? []),
      }),
    ).toEqual([]))
})
