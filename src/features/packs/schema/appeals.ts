import type { z } from 'zod'
import type { AppealRouteData, AppealRouteWhenSchema } from '@/features/packs/schema/appealRoutes'

export const APPEAL_NODE_KINDS = [
  'administrative_decision',
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
  'board_appeal',
  'rehearing_motion',
  'rehearing_outcome',
  'court_petition',
] as const
export type AppealNodeKind = (typeof APPEAL_NODE_KINDS)[number]

export type AppealRouteWhen = z.infer<typeof AppealRouteWhenSchema>

export type AppealRoute = AppealRouteData
