import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ApplicationStage } from '@/features/applications/applicationStage'

const STAGES = new Map<string, ApplicationStage>(
  Object.entries({
    draft: { category: 'intake', draft: true, entered: null },
    submitted: { category: 'intake', draft: false, entered: null },
    under_review: { category: 'open', draft: false, entered: null },
    decided: { category: 'decided', draft: false, entered: null },
    issued: { category: 'active', draft: false, entered: null },
    suspended: { category: 'active', draft: false, entered: 'suspend' },
    closed: { category: 'closed_approved', draft: false, entered: null },
    denied: { category: 'closed_denied', draft: false, entered: null },
    withdrawn: { category: 'closed_other', draft: false, entered: 'withdraw' },
    expired: { category: 'closed_other', draft: false, entered: 'expire' },
  } satisfies Record<string, ApplicationStage>),
)

export function stageOfKey(key: string): ApplicationStage {
  const stage = STAGES.get(key)
  if (stage === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no stage for ${key}`)
  return stage
}
