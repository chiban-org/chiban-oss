import type { AuthoritySlot, OrderingSlot, PackManifest } from '@/features/packs/schema'
import { authorityRows } from '@/features/slots/authorityForm'
import { orderIssues } from '@/features/slots/ordering'
import { orderingPairs } from '@/features/slots/orderingForm'
import {
  XX_CONDITIONAL_USE_REVIEW,
  XX_ORDERING_SLOT,
  XX_ORDERING_SLOTS,
  XX_SITE_PLAN_REVIEW,
} from '@/test/packs/xx/orderingSlots'
import { XX_PLAT_SLOTS } from '@/test/packs/xx/slots'
import { manifestIssues, manifestWith, readLoaded } from './manifestSites'
import { type FieldProbe, probe } from './probe'

type Observe = (manifest: PackManifest) => unknown

const PLAT = XX_PLAT_SLOTS.manifest
const ORDERING = XX_ORDERING_SLOTS.manifest

const AUTHORITY: AuthoritySlot = (PLAT.authoritySlots ?? [])[0] as AuthoritySlot
const ELECTED: AuthoritySlot = {
  ...AUTHORITY,
  boundBy: 'party_election',
  actorFor: 'third_party_reviewer',
}

const authorityManifest = (slot: AuthoritySlot): PackManifest =>
  manifestWith({ authoritySlots: [slot] }, PLAT)

const orderingManifest = (slot: OrderingSlot): PackManifest =>
  manifestWith({ orderingSlots: [slot] }, ORDERING)

function authorityProbe(
  mutate: (slot: AuthoritySlot) => AuthoritySlot,
  observe: Observe,
  base: AuthoritySlot = AUTHORITY,
): FieldProbe {
  return probe<AuthoritySlot>({
    base: () => base,
    mutate,
    observe: (slot) => observe(authorityManifest(slot)),
  })
}

function orderingProbe(mutate: (slot: OrderingSlot) => OrderingSlot, observe: Observe): FieldProbe {
  return probe<OrderingSlot>({
    base: () => XX_ORDERING_SLOT,
    mutate,
    observe: (slot) => observe(orderingManifest(slot)),
  })
}

const rowNames: Observe = (manifest) =>
  readLoaded(manifest, () => authorityRows().map((r) => r.name))
const pairNames: Observe = (manifest) =>
  readLoaded(manifest, () => orderingPairs().map((p) => p.name))

const CYCLE = {
  key: 'default' as const,
  constraints: [
    { slot: XX_ORDERING_SLOT.key, before: XX_SITE_PLAN_REVIEW, after: XX_CONDITIONAL_USE_REVIEW },
    { slot: XX_ORDERING_SLOT.key, before: XX_CONDITIONAL_USE_REVIEW, after: XX_SITE_PLAN_REVIEW },
  ],
}
const cycleText: Observe = (manifest) => readLoaded(manifest, () => orderIssues(CYCLE))

const firstKind = (slot: OrderingSlot, change: Partial<OrderingSlot['reviewKinds'][number]>) => ({
  ...slot,
  reviewKinds: slot.reviewKinds.map((r, i) => (i === 0 ? { ...r, ...change } : r)),
})

export function slotProbes(): Record<string, FieldProbe> {
  return {
    'authority_slot.key': authorityProbe((s) => ({ ...s, key: 'xx.renamed_slot' }), manifestIssues),
    'authority_slot.boardTypes': authorityProbe(
      (s) => ({ ...s, boardTypes: ['xx.nope'] }),
      manifestIssues,
    ),
    'authority_slot.boundBy': authorityProbe((s) => ({ ...s, boundBy: 'agreement' }), rowNames),
    'authority_slot.perArea': authorityProbe((s) => ({ ...s, perArea: undefined }), rowNames),
    'authority_slot.actorFor': authorityProbe(
      (s) => ({ ...s, actorFor: undefined }),
      manifestIssues,
      ELECTED,
    ),
    'ordering_slot.key': orderingProbe((s) => ({ ...s, key: 'xx.renamed_order' }), manifestIssues),
    'ordering_slot.label': orderingProbe((s) => ({ ...s, label: 'Renamed review' }), cycleText),
    'ordering_slot.reviewKinds.key': orderingProbe(
      (s) => firstKind(s, { key: 'xx.renamed_review' }),
      pairNames,
    ),
    'ordering_slot.reviewKinds.label': orderingProbe(
      (s) => firstKind(s, { label: 'Renamed' }),
      cycleText,
    ),
    'ordering_slot.reviewKinds.lifecycle': orderingProbe(
      (s) => firstKind(s, { lifecycle: 'xx.nowhere' }),
      manifestIssues,
    ),
    'ordering_slot.linkKind': orderingProbe(
      (s) => ({ ...s, linkKind: 'xx.other_link' }),
      manifestIssues,
    ),
  }
}
