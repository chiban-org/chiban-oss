import { z } from 'zod'
import { ENGINE_EVENTS } from '@/features/lifecycle/events/engineEvents'
import {
  type NoticeVocabulary,
  noticeEvents,
} from '@/features/lifecycle/steps/vocabulary/noticeParams'
import type { ClockLength, FactCondition } from '../factConditions'
import type { Lifecycle } from '../lifecycle'
import type { PackManifestData } from '../manifest'
import { RESERVED_EVENTS } from '../reservedEvents'
import { type CertificateKind, CertificateKindSchema, certificateIssues } from './stepsCertificates'
import { documentStepIssues } from './stepsDocuments'
import {
  coverEvents,
  type ItemisedSpec,
  ItemisedSpecSchema,
  itemisedIssues,
  itemisedKeyRefs,
} from './stepsItemised'
import type { TransitionKeyRef } from './types'

export const CLOCK_RULE_FIELDS = {}
export const LENGTHS = [] as const
export const LENGTH_UNITS = [] as const
export const MANIFEST_FIELDS = {
  certificateKinds: z.array(CertificateKindSchema).optional(),
}
export type Manifest = { certificateKinds?: CertificateKind[] }
export type { CertificateKind }
export const TRANSITION_FIELDS = {
  itemised: ItemisedSpecSchema.array().min(1).optional(),
}
export type { ItemisedSpec }
export const STATE_FIELDS = {}
export const EVENT_FIELDS = {}
export const HOLD_KIND_FIELDS = {}
export const LINK_KIND_FIELDS = {}
export const FACTS = [] as const
export type Fact = never
export const FACT_NAMES = [] as const

function noticeEventIssues(m: PackManifestData): string[] {
  const known = new Set<string>([
    ...RESERVED_EVENTS,
    ...Object.values(ENGINE_EVENTS).flat(),
    ...(m.events ?? []).map((e) => e.key),
  ])
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      t.action.type === 'notice'
        ? noticeEvents(t.action as NoticeVocabulary)
            .filter((event) => !known.has(event))
            .map(
              (event) =>
                `Lifecycle ${l.key}@${String(l.version)} move ${t.key} times its notice by event ${event}, which the pack does not declare.`,
            )
        : [],
    ),
  )
}

export function issues(m: PackManifestData): string[] {
  const lifecycles = m.lifecycles ?? []
  return [
    ...itemisedIssues(lifecycles),
    ...certificateIssues(m.certificateKinds ?? [], lifecycles),
    ...noticeEventIssues(m),
    ...documentStepIssues(lifecycles),
  ]
}

export function transitionKeyRefs(lifecycle: Lifecycle, _m: PackManifestData): TransitionKeyRef[] {
  return itemisedKeyRefs(lifecycle)
}

export function emittedEvents(m: PackManifestData): string[] {
  return coverEvents(m.lifecycles ?? [])
}

export function usedEvents(m: PackManifestData): string[] {
  return (m.lifecycles ?? []).flatMap((l) =>
    l.transitions.flatMap((t) =>
      t.action.type === 'notice' ? noticeEvents(t.action as NoticeVocabulary) : [],
    ),
  )
}

export function factText(_cond: FactCondition): string | undefined {
  return undefined
}

export function lengthText(_length: ClockLength): string | undefined {
  return undefined
}
