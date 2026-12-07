import type { ApplicationContext } from '@/features/applications/context'
import { applicationStatusOf } from '@/features/lifecycle/caseStatus'

export function portalStateLabel(app: ApplicationContext): string {
  return applicationStatusOf(app, app.hold).portalLabel
}
