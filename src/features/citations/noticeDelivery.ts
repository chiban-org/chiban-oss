import type { FinalNoticeMethod } from '@/db/schema'

export interface NoticeDelivery {
  method: FinalNoticeMethod
  residentInformed?: boolean
}

export function deliveryProblem(delivery: NoticeDelivery): 'resident_not_confirmed' | null {
  return delivery.method === 'left_at_residence' && delivery.residentInformed !== true
    ? 'resident_not_confirmed'
    : null
}
