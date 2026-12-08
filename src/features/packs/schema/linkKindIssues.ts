import { shapeOf } from './linkKindFields'
import type { PackManifestData } from './manifest'

type LinkKindData = NonNullable<PackManifestData['linkKinds']>[number]

const SHAPE_ENDS: ReadonlyMap<string, { from: string; to: string | null }> = new Map([
  ['project', { from: 'project_case', to: null }],
  ['town', { from: 'town_case', to: null }],
  ['heard_as', { from: 'appeal', to: 'application' }],
])

function shapeIssue(k: LinkKindData): string[] {
  const shape = shapeOf(k)
  const ends = SHAPE_ENDS.get(shape)
  if (ends === undefined) return []
  if (k.from === ends.from && (ends.to === null || k.to === ends.to)) return []
  return [
    `linkKind ${k.key}: shape ${shape} needs from ${ends.from} and to ${ends.to ?? 'any case kind'}`,
  ]
}

export function linkKindIssues(m: PackManifestData): string[] {
  return (m.linkKinds ?? []).flatMap((k) => [
    ...shapeIssue(k),
    ...(k.delivers !== undefined && !['project', 'town'].includes(shapeOf(k))
      ? [`linkKind ${k.key}: delivers needs shape project or town`]
      : []),
  ])
}
