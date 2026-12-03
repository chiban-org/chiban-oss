import { loadFollowUpsPanel } from '@/features/followUps/panelData'
import type { StaffContext } from '@/server/requireStaff'

export async function loadFollowUpsData(ctx: StaffContext, applicationId: string) {
  return await loadFollowUpsPanel(ctx.db, ctx.actor, applicationId, ctx.signal)
}
