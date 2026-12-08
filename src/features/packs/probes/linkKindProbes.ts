import { describeUnmet } from '@/features/lifecycle/facts/describeUnmet'
import { linkKindOf } from '@/features/lifecycle/links/caseLinks'
import type { LinkKind, PackManifest } from '@/features/packs/schema'
import { appealRouteIssues } from '@/features/packs/schema/appealRoutes'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import { XX_BOARD_APPEAL, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'
import { PROBE_CONTEXT } from './factProbes'
import { BASE_FILTER, LINK_KEY, manifestOfLink, REACH, reachFits } from './linkKindFixtures'
import { manifestIssues, readLoaded } from './manifestSites'
import { type FieldProbe, probe } from './probe'

type Observe = (manifest: PackManifest) => unknown

const UNMET = {
  fact: 'linked',
  link: LINK_KEY,
  quantifier: 'none',
  match: {},
} as const

const UNMET_CONTEXT = {
  ...PROBE_CONTEXT,
  links: PROBE_CONTEXT.links.map((l) => ({ ...l, kind: LINK_KEY, otherNumber: 'XX-7' })),
}

const sentence: Observe = (manifest) =>
  readLoaded(manifest, () => describeUnmet(UNMET, UNMET_CONTEXT))

const found: Observe = (manifest) => readLoaded(manifest, () => linkKindOf(LINK_KEY) !== null)

const ROUTE = {
  ...XX_ROUTE,
  linkKind: LINK_KEY,
  lifecycle: XX_BOARD_APPEAL.key,
}

const routeIssues: Observe = (manifest) =>
  appealRouteIssues([ROUTE], {
    ...manifest,
    lifecycles: [...(manifest.lifecycles ?? []), XX_BOARD_APPEAL],
  })

const APPEAL_OF: LinkKind = {
  key: LINK_KEY,
  label: 'Probe appeal of',
  from: 'appeal',
  to: 'application',
  targetsMove: true,
}

const HEARD: LinkKind = {
  key: LINK_KEY,
  label: 'Probe heard as',
  shape: 'heard_as',
  from: 'appeal',
  to: 'application',
}

export function linkProbe(
  mutate: (kind: LinkKind) => LinkKind,
  observe: Observe,
  base: LinkKind = REACH,
): FieldProbe {
  return probe<LinkKind>({
    base: () => base,
    mutate,
    observe: (kind) => observe(manifestOfLink(kind)),
  })
}

function filterProbe(
  to: 'delivers' | 'holdsReach',
  change: (filter: MemberFilter) => MemberFilter,
): FieldProbe {
  return linkProbe(
    (k) =>
      to === 'delivers'
        ? { ...k, delivers: k.delivers && { ...k.delivers, to: change(k.delivers.to) } }
        : {
            ...k,
            holdsReach: k.holdsReach?.map((r) => ({ ...r, to: change(r.to) })),
          },
    reachFits,
  )
}

const FILTER_CHANGES: Record<string, (f: MemberFilter) => MemberFilter> = {
  caseKinds: (f) => ({ ...f, caseKinds: ['town_case'] }),
  classifications: (f) => ({ ...f, classifications: ['nonresidential'] }),
  inCategory: (f) => ({ ...f, inCategory: ['closed_other'] }),
  'filed.before': (f) => ({ ...f, filed: { ...f.filed, before: 'source_event' } }),
  'filed.after': (f) => ({ ...f, filed: { ...f.filed, after: 'link' } }),
  clockRunning: (f) => ({ ...f, clockRunning: ['xx.sr.record_grant'] }),
}

export function linkKindProbes(): Record<string, FieldProbe> {
  const filters = (['delivers', 'holdsReach'] as const).flatMap((to) =>
    Object.entries(FILTER_CHANGES).map(([path, change]): [string, FieldProbe] => [
      `link_kind.${to}.to.${path}`,
      filterProbe(to, change),
    ]),
  )
  return {
    ...Object.fromEntries(filters),
    'link_kind.key': linkProbe((k) => ({ ...k, key: 'xx.renamed_reach' }), found),
    'link_kind.label': linkProbe((k) => ({ ...k, label: 'Renamed reach' }), sentence),
    'link_kind.unmetText': linkProbe(
      (k) => ({ ...k, unmetText: 'Blocked by {number}.' }),
      sentence,
    ),
    'link_kind.from': linkProbe((k) => ({ ...k, from: 'application' }), reachFits),
    'link_kind.to': linkProbe((k) => ({ ...k, to: 'project_case' }), manifestIssues, HEARD),
    'link_kind.shape': linkProbe((k) => ({ ...k, shape: 'project' }), reachFits),
    'link_kind.targetsMove': linkProbe(
      ({ targetsMove: _dropped, ...k }) => k,
      routeIssues,
      APPEAL_OF,
    ),
    'link_kind.delivers.events': linkProbe(
      (k) => ({ ...k, delivers: k.delivers && { ...k.delivers, events: ['xx.review_opened'] } }),
      reachFits,
    ),
    'link_kind.holdsReach.holdKind': linkProbe(
      (k) => ({ ...k, holdsReach: [{ holdKind: 'xx.other_hold', to: BASE_FILTER }] }),
      reachFits,
    ),
  }
}
