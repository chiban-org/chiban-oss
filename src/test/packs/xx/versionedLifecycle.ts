import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_SITE_REVIEW } from './lifecycle'
import { XX_SR_CITATION } from './lifecycleRules'

export const XX_VERSIONED_KEY = 'xx.versioned'

const DECIDE: LifecycleTransition = {
  key: 'decide',
  label: 'Decide',
  from: 'staff_review',
  to: { approve: 'decided', deny: 'denied' },
  action: { type: 'staff_action', outcomes: ['approve', 'deny'] },
  actors: ['official'],
  citation: XX_SR_CITATION,
}

const CLOSE: LifecycleTransition = {
  key: 'close',
  label: 'Close',
  from: 'decided',
  to: 'closed',
  action: { type: 'staff_action' },
  actors: ['official'],
}

const V1: Lifecycle = {
  key: XX_VERSIONED_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    { key: 'review', label: 'In review', category: 'open' },
    { key: 'decided', label: 'Decided', category: 'closed_approved', terminal: true },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
  ],
  transitions: [
    {
      key: 'take_up',
      label: 'Take up',
      from: 'submitted',
      to: 'review',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    { ...DECIDE, from: 'review' },
  ],
}

const V2: Lifecycle = {
  key: XX_VERSIONED_KEY,
  version: 2,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    { key: 'staff_review', label: 'Staff review', category: 'open' },
    { key: 'site_visit', label: 'Site visit', category: 'open' },
    { key: 'decided', label: 'Decided', category: 'decided' },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
    { key: 'closed', label: 'Closed', category: 'closed_approved', terminal: true },
  ],
  transitions: [
    {
      key: 'take_up',
      label: 'Take up',
      from: 'submitted',
      to: 'staff_review',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: 'visit',
      label: 'Visit the site',
      from: 'staff_review',
      to: 'site_visit',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    { ...DECIDE, from: ['staff_review', 'site_visit'] },
    CLOSE,
  ],
  lifecycleTransitions: [{ fromVersion: 1, states: { review: 'staff_review' } }],
}

const MANIFEST = {
  ...XX_LIFECYCLE.manifest,
  classifications: [
    ...XX_LIFECYCLE.manifest.classifications,
    { ...XX_SITE_REVIEW, key: 'xx.versioned_review', lifecycleKey: XX_VERSIONED_KEY },
  ],
  lifecycles: [...(XX_LIFECYCLE.manifest.lifecycles ?? []), V1, V2],
}

export const XX_VERSIONED: StatePack = {
  ...XX_LIFECYCLE,
  manifest: MANIFEST,
  classificationKeys: MANIFEST.classifications.map((c) => c.key),
}

export const XX_VERSIONED_V1 = V1
export const XX_VERSIONED_V2 = V2
