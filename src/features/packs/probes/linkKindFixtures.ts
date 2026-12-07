import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { memberFits } from '@/features/lifecycle/links/memberFilter'
import type { LifecycleTransition, LinkKind, PackManifest } from '@/features/packs/schema'
import type { MemberFilter } from '@/features/packs/schema/linkKindFields'
import { reachesOf } from '@/features/townCases/townReach'
import {
  XX_BYLAW_NOTICED,
  XX_CURATIVE_MORATORIUM,
  XX_TOWN_CASE_PACK,
} from '@/test/packs/xx/townCase'
import type { CivilDate } from '@/types/civilDate'
import { CONDITION_CONTEXT } from './conditionCases'
import { manifestWith } from './manifestSites'

export const LINK_KEY = 'xx.probe_reach'

export const BASE_FILTER: MemberFilter = {
  caseKinds: ['application'],
  classifications: ['residential'],
  inCategory: ['open'],
  filed: { before: 'link', after: 'source_event' },
  clockRunning: ['xx.sr.decision'],
}

export const REACH: LinkKind = {
  key: LINK_KEY,
  label: 'Probe reach',
  shape: 'town',
  from: 'town_case',
  to: 'application',
  unmetText: 'Held by {label} {number}.',
  targetsMove: true,
  mayReopen: true,
  delivers: { events: [XX_BYLAW_NOTICED], to: BASE_FILTER },
  holdsReach: [{ holdKind: XX_CURATIVE_MORATORIUM, to: BASE_FILTER }],
}

const TRANSITION: LifecycleTransition = {
  key: 'probe_adopt',
  label: 'Adopt',
  from: 'published',
  action: { type: 'staff_action' },
  actors: ['official'],
  emits: [XX_BYLAW_NOTICED],
  effects: [{ type: 'place_hold', holdKind: XX_CURATIVE_MORATORIUM, target: 'members' }],
}

export function manifestOfLink(kind: LinkKind): PackManifest {
  const base = XX_TOWN_CASE_PACK.manifest
  return manifestWith({ linkKinds: [...(base.linkKinds ?? []), kind] }, base)
}

const MEMBER: CaseFactContext = { ...CONDITION_CONTEXT }

const VIEW = {
  kind: 'application',
  classification: 'residential',
  category: 'open',
  filedOn: '2027-06-01' as CivilDate,
  facts: MEMBER,
} as const

const ANCHORS = { sourceOn: '2027-01-01' as CivilDate, linkOn: '2027-12-31' as CivilDate }

export function reachFits(manifest: PackManifest): unknown {
  return reachesOf(TRANSITION, manifest)
    .filter((r) => r.kind.key === LINK_KEY)
    .map((r) => [r.holdKind, memberFits(VIEW, r.filter, ANCHORS)])
}
