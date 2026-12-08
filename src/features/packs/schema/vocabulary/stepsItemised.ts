import { z } from 'zod'
import type { Lifecycle, LifecycleTransition } from '../lifecycle'

export const ItemisedSpecSchema = z.strictObject({
  field: z.string().min(1),
  label: z.string().min(1),
  requireCitation: z.literal(true).optional(),
  from: z
    .strictObject({
      transition: z.string().min(1),
      field: z.string().min(1),
      mode: z.enum(['subset', 'choice']),
    })
    .optional(),
  coversEmits: z.string().min(1).optional(),
})
export type ItemisedSpec = z.infer<typeof ItemisedSpecSchema>

export const COVER_EFFECT = 'emit_if_covered'

const STEP_FIELDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  offer: { options: 'multiselect' },
  offer_response: { accepted_option: 'select' },
}

export function moveFieldTypes(t: LifecycleTransition): ReadonlyMap<string, string> {
  const extra = (t.action.extraFields as { key: string; type: string }[] | undefined) ?? []
  const fixed = Object.entries(STEP_FIELDS[t.action.type] ?? {})
  return new Map([...fixed, ...extra.map((f) => [f.key, f.type] as const)])
}

function fieldIssue(where: string, t: LifecycleTransition, spec: ItemisedSpec): string[] {
  const type = moveFieldTypes(t).get(spec.field)
  if (spec.from?.mode === 'choice') {
    return type === 'text' || type === 'select'
      ? []
      : [`${where} itemises ${spec.field}, which is not a text or select field of the move.`]
  }
  return type === 'textarea'
    ? []
    : [`${where} itemises ${spec.field}, which is not a textarea field of the move.`]
}

function earlierIssue(where: string, lifecycle: Lifecycle, spec: ItemisedSpec): string[] {
  const from = spec.from
  if (from === undefined) return []
  const earlier = lifecycle.transitions.find((t) => t.key === from.transition)
  if (earlier === undefined) {
    return [
      `${where} itemises against move ${from.transition}, which the lifecycle does not declare.`,
    ]
  }
  const listed = (earlier.itemised ?? []).some((s) => s.field === from.field)
  const multi = moveFieldTypes(earlier).get(from.field) === 'multiselect'
  return listed || multi
    ? []
    : [
        `${where} reads earlier items from ${from.transition}.${from.field}, which is neither an itemised field nor a multiselect of that move.`,
      ]
}

function coverIssue(where: string, t: LifecycleTransition, spec: ItemisedSpec): string[] {
  if (spec.coversEmits === undefined) return []
  const out: string[] = []
  if (spec.from?.mode !== 'subset') {
    out.push(
      `${where} emits ${spec.coversEmits} on cover, which needs a subset of an earlier move.`,
    )
  }
  if (!(t.effects ?? []).some((e) => e.type === COVER_EFFECT)) {
    out.push(`${where} declares coversEmits without the ${COVER_EFFECT} effect.`)
  }
  return out
}

function choosesFromOffer(lifecycle: Lifecycle, spec: ItemisedSpec): boolean {
  const from = spec.from
  if (spec.field !== 'accepted_option' || from?.mode !== 'choice') return false
  const earlier = lifecycle.transitions.find((e) => e.key === from.transition)
  return earlier?.action.type === 'offer' && from.field === 'options'
}

function offerIssue(where: string, lifecycle: Lifecycle, t: LifecycleTransition): string[] {
  if (t.action.type !== 'offer_response') return []
  return (t.itemised ?? []).some((spec) => choosesFromOffer(lifecycle, spec))
    ? []
    : [`${where} records accepted_option without itemising it as a choice from an offer move.`]
}

function transitionIssues(lifecycle: Lifecycle, t: LifecycleTransition): string[] {
  const where = `Lifecycle ${lifecycle.key}@${String(lifecycle.version)} move ${t.key}`
  const specs = t.itemised ?? []
  const out = specs.flatMap((spec) => [
    ...fieldIssue(where, t, spec),
    ...earlierIssue(where, lifecycle, spec),
    ...coverIssue(where, t, spec),
  ])
  out.push(...offerIssue(where, lifecycle, t))
  const runsCover = (t.effects ?? []).some((e) => e.type === COVER_EFFECT)
  if (runsCover && !specs.some((s) => s.coversEmits !== undefined)) {
    out.push(`${where} runs ${COVER_EFFECT} but no itemised field declares coversEmits.`)
  }
  return out
}

export function itemisedIssues(lifecycles: readonly Lifecycle[]): string[] {
  return lifecycles.flatMap((l) => l.transitions.flatMap((t) => transitionIssues(l, t)))
}

export function coverEvents(lifecycles: readonly Lifecycle[]): string[] {
  return lifecycles.flatMap((l) =>
    l.transitions.flatMap((t) => (t.itemised ?? []).flatMap((s) => s.coversEmits ?? [])),
  )
}

export function itemisedKeyRefs(lifecycle: Lifecycle): { key: string; site: string }[] {
  return lifecycle.transitions.flatMap((t) =>
    (t.itemised ?? []).flatMap((s) =>
      s.from === undefined
        ? []
        : [{ key: s.from.transition, site: `the itemised ${s.field} of ${t.key}` }],
    ),
  )
}
