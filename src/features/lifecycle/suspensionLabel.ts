import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'

const SUSPENDED = 'Suspended'

export function suspensionLabel(): string {
  const suspension = packRoles().rules.appealSuspension
  return suspension === null ? SUSPENDED : ruleByKey(loadPack(), suspension).label
}
