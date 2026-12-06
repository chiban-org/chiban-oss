import { and, asc, eq } from 'drizzle-orm'
import type { Capability } from '@/constants/capabilities'
import type { DbOrTx } from '@/db/client'
import { roleCapabilities, userRoles, users } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { userMayActOnClassification } from '@/features/authz/classificationScope'
import { boardOfApplication } from '@/features/boards/boardOf'
import { isDisqualifiedOn } from '@/features/lifecycle/disqualifications/checks'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import type { CivilDate } from '@/types/civilDate'

export interface PanelDecider {
  userId: string
  name: string
}

function capabilityFor(purpose: MovePurpose | undefined, hasBoard: boolean): Capability | null {
  if (purpose === 'decide') return hasBoard ? 'board.record' : 'permit.issue'
  if (purpose === 'refuse' || purpose === 'issue') return 'permit.issue'
  return null
}

export async function decidersFor(
  db: DbOrTx,
  app: ApplicationContext,
  transition: LifecycleTransition,
  decidedOn: CivilDate | null,
  signal: AbortSignal,
): Promise<PanelDecider[]> {
  if (transition.action.type !== 'staff_action') return []
  const capability = capabilityFor(transition.purpose, boardOfApplication(app) !== null)
  if (capability === null) return []
  return await holdersOf(db, app, capability, decidedOn, signal)
}

export async function staffDecidersFor(
  db: DbOrTx,
  app: ApplicationContext,
  decidedOn: CivilDate,
  signal: AbortSignal,
): Promise<PanelDecider[]> {
  return await holdersOf(db, app, 'permit.issue', decidedOn, signal)
}

async function holdersOf(
  db: DbOrTx,
  app: ApplicationContext,
  capability: Capability,
  decidedOn: CivilDate | null,
  signal: AbortSignal,
): Promise<PanelDecider[]> {
  const holders = await db
    .selectDistinct({ userId: users.id, name: users.displayName })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(
      roleCapabilities,
      and(eq(roleCapabilities.role, userRoles.role), eq(roleCapabilities.capability, capability)),
    )
    .where(and(eq(users.isActive, true), eq(users.kind, 'staff')))
    .orderBy(asc(users.displayName))
  const ref = { kind: 'application', id: app.id } as const
  const out: PanelDecider[] = []
  for (const holder of holders) {
    const scoped = await userMayActOnClassification(
      db,
      holder.userId,
      capability,
      app.typeBody.classification,
      signal,
    )
    if (!scoped) continue
    if (decidedOn === null || !(await isDisqualifiedOn(db, ref, holder.userId, decidedOn))) {
      out.push(holder)
    }
  }
  return out
}
