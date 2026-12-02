import { boardKindOf } from '@/features/applications/applicationTypeSchema'
import { functionOfBoard } from '@/features/boards/boardFunctions'
import { activePack } from '@/features/packs/registry'
import { functionBoardShort } from '@/features/packs/vocabulary'

export interface GroupableType {
  key: string
  label: string
  classification?: string | undefined
}

export interface CommonJob {
  key: string
  title: string
  description: string
}

export interface TypeGroup {
  id: GroupId
  title: string
  types: GroupableType[]
}

export type GroupId = 'building' | 'planning' | 'appeals' | 'other'

const GROUP_ORDER: readonly GroupId[] = ['building', 'planning', 'appeals', 'other']

function groupTitle(id: GroupId): string {
  if (id === 'planning' || id === 'appeals') return functionBoardShort(id)
  return id === 'building' ? 'Building office' : 'Registrations and other'
}

function groupOf(type: GroupableType): GroupId {
  const board = boardKindOf(type.classification)
  const fn = board === null ? null : functionOfBoard(board)
  if (fn === 'planning' || fn === 'appeals') return fn
  const office = activePack().portal.officeClassifications
  return type.classification !== undefined && office.includes(type.classification)
    ? 'building'
    : 'other'
}

export function groupPortalTypes(types: readonly GroupableType[]): {
  common: CommonJob[]
  groups: TypeGroup[]
} {
  const published = new Set(types.map((t) => t.key))
  const common = activePack().portal.commonJobs.filter((job) => published.has(job.key))
  const commonKeys = new Set(common.map((c) => c.key))
  const rest = types.filter((t) => !commonKeys.has(t.key))
  const groups = GROUP_ORDER.map((id) => ({
    id,
    title: groupTitle(id),
    types: rest.filter((t) => groupOf(t) === id),
  })).filter((g) => g.types.length > 0)
  return { common, groups }
}
