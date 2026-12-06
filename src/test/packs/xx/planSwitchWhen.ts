import type { Lifecycle, ProceedingClassification, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_OPTIONAL_CLASSIFICATION } from './optionalStateLifecycle'
import { xxPackWith } from './variants'

export const XX_FAST_TRACK_SWITCH = 'xx.fast_track'
export const XX_FAST_TRACK_KEY = 'xx.fast_track_case'
export const XX_FAST_TRACK_TYPE_KEY = 'FTC'

const STAFF = { type: 'staff_action' as const }

const FAST_TRACK_LIFECYCLE: Lifecycle = {
  key: XX_FAST_TRACK_KEY,
  version: 1,
  caseKind: 'application',
  initial: 'submitted',
  states: [
    { key: 'submitted', label: 'Submitted', category: 'intake' },
    { key: 'under_review', label: 'Under review', category: 'open' },
    { key: 'approved', label: 'Approved', category: 'closed_approved', terminal: true },
  ],
  transitions: [
    {
      key: 'fast_track',
      label: 'Approve on the fast track',
      from: 'submitted',
      to: 'approved',
      action: STAFF,
      actors: ['official'],
      when: { fact: 'switch', key: XX_FAST_TRACK_SWITCH, is: true },
    },
    {
      key: 'take_up',
      label: 'Take up for review',
      from: 'submitted',
      to: 'under_review',
      action: STAFF,
      actors: ['official'],
    },
    {
      key: 'approve',
      label: 'Approve after review',
      from: 'under_review',
      to: 'approved',
      action: STAFF,
      actors: ['official'],
    },
  ],
}

const CLASSIFICATION: ProceedingClassification = {
  ...XX_OPTIONAL_CLASSIFICATION,
  key: XX_FAST_TRACK_KEY,
  label: 'Fast track case',
  lifecycleKey: XX_FAST_TRACK_KEY,
}

const BASE = XX_PACK.manifest

export const XX_PLAN_SWITCH_WHEN: StatePack = xxPackWith({
  manifest: {
    ...BASE,
    classifications: [...BASE.classifications, CLASSIFICATION],
    lifecycles: [...(BASE.lifecycles ?? []), FAST_TRACK_LIFECYCLE],
    switches: [
      ...(BASE.switches ?? []),
      { key: XX_FAST_TRACK_SWITCH, label: 'Fast track is open', default: false },
    ],
  },
  pack: { ruleAreas: XX_PACK.ruleAreas },
})
