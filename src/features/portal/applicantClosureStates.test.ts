import { KY_PACK } from '@packs/ky'
import { KY_MA_LIFECYCLE_KEY } from '@packs/ky/lifecycles/mapAmendment'
import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { StatePack } from '@/features/packs/schema'

const CORE_PORTAL_CATEGORIES = ['intake', 'open']
const RUNNER_CASES_AT_CORE = [KY_MA_LIFECYCLE_KEY]

function laterApplicantClosures(pack: StatePack): string[] {
  return (pack.manifest.lifecycles ?? [])
    .filter((l) => l.caseKind === 'application' && !RUNNER_CASES_AT_CORE.includes(l.key))
    .flatMap((lifecycle) => {
      const categoryOf = (key: string) => lifecycle.states.find((s) => s.key === key)?.category
      return lifecycle.transitions
        .filter(
          (t) =>
            t.actors.includes('applicant') &&
            typeof t.to === 'string' &&
            categoryOf(t.to) === 'closed_other',
        )
        .flatMap((t) =>
          [t.from]
            .flat()
            .filter((from) => !CORE_PORTAL_CATEGORIES.includes(categoryOf(from) ?? ''))
            .map((from) => `${lifecycle.key} ${t.key} from ${from}`),
        )
    })
}

describe('applicant closures in the shipped packs, as the core portal admitted them', () => {
  it.each([
    ['nh', NH_PACK],
    ['me', ME_PACK],
    ['ky', KY_PACK],
  ])('%s lets an applicant close an application only from intake or review', (_, pack) =>
    expect(laterApplicantClosures(pack)).toEqual([]))
})
