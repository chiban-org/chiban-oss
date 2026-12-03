import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import { loadPermitReviewPanel } from '@/features/permitReview/panelData'
import type { StaffContext } from '@/server/requireStaff'

export async function loadFollowUpsData(ctx: StaffContext, applicationId: string) {
  const [followUps, permitReview] = await Promise.all([
    loadFollowUpsPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
    loadPermitReviewPanel(ctx.db, ctx.actor, applicationId, ctx.signal),
  ])
  return { followUps, permitReview }
}
