import type { ItemisedSpec } from '@/features/packs/schema/vocabulary/stepsItemised'
import { itemLines } from './itemLines'

export interface EarlierItem {
  key: string
}

function repeated(keys: readonly string[]): string | undefined {
  return keys.find((key, i) => keys.indexOf(key) !== i)
}

function choiceProblem(value: unknown, earlier: readonly EarlierItem[] | null): string | null {
  const key = typeof value === 'string' ? value.trim() : ''
  if (earlier === null) return 'no_earlier_move'
  return earlier.some((e) => e.key === key) ? null : `not_in_earlier:${key}`
}

function listProblem(
  spec: ItemisedSpec,
  value: unknown,
  earlier: readonly EarlierItem[] | null,
): string | null {
  const parsed = itemLines(typeof value === 'string' ? value : '')
  if (!parsed.ok) return parsed.error
  const items = parsed.value
  const twice = repeated(items.map((i) => i.key))
  if (twice !== undefined) return `duplicate_item:${twice}`
  const uncited =
    spec.requireCitation === true ? items.find((i) => i.citation === undefined) : undefined
  if (uncited !== undefined) return `citation_required:${uncited.key}`
  if (spec.from === undefined) return null
  if (earlier === null) return 'no_earlier_move'
  const stray = items.find((i) => !earlier.some((e) => e.key === i.key))
  return stray === undefined ? null : `not_in_earlier:${stray.key}`
}

export function itemisedProblem(
  spec: ItemisedSpec,
  payloadValue: unknown,
  earlier: readonly EarlierItem[] | null,
): string | null {
  if (payloadValue === undefined || payloadValue === null) return null
  return spec.from?.mode === 'choice'
    ? choiceProblem(payloadValue, earlier)
    : listProblem(spec, payloadValue, earlier)
}

export function itemKeysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string')
  if (typeof value !== 'string') return []
  const parsed = itemLines(value)
  return parsed.ok ? parsed.value.map((i) => i.key) : []
}

export function coversEvery(value: unknown, earlier: readonly EarlierItem[]): boolean {
  const keys = itemKeysOf(value)
  return earlier.every((e) => keys.includes(e.key))
}
