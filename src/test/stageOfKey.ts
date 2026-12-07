import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ApplicationStage } from '@/features/applications/applicationStage'

const STAGES = new Map<string, ApplicationStage>(
  Object.entries({
    draft: { category: 'intake', draft: true, entered: null, suspended: false },
    submitted: { category: 'intake', draft: false, entered: null, suspended: false },
    under_review: { category: 'open', draft: false, entered: null, suspended: false },
    decided: { category: 'decided', draft: false, entered: null, suspended: false },
    issued: { category: 'active', draft: false, entered: null, suspended: false },
    suspended: { category: 'active', draft: false, entered: null, suspended: true },
    closed: { category: 'closed_approved', draft: false, entered: null, suspended: false },
    denied: { category: 'closed_denied', draft: false, entered: null, suspended: false },
    withdrawn: { category: 'closed_other', draft: false, entered: 'withdraw', suspended: false },
    expired: { category: 'closed_other', draft: false, entered: 'expire', suspended: false },
  } satisfies Record<string, ApplicationStage>),
)

export function stageOfKey(key: string): ApplicationStage {
  const stage = STAGES.get(key)
  if (stage === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no stage for ${key}`)
  return stage
}
