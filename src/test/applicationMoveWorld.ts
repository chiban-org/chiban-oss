import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { applicationConditions, applications, holdPermitActions } from '@/db/schema'
import type { AnyActor } from '@/features/audit/actorRef'
import type { Actor } from '@/features/auth/actor'
import {
  type ApplicationMoveRequest,
  moveApplication,
} from '@/features/lifecycle/kinds/applicationMoves'
import type { CivilDate } from '@/types/civilDate'
import type { AppLifecycleWorld } from './appLifecycleWorld'
import { makeApplication } from './applicationFixtures'

const signal = new AbortController().signal
export const SYSTEM_ACTOR = { kind: 'system', job: 'clocks.daily' } as const

export const at = (day: string) => new Date(`${day}T16:00:00Z`)

export function applicationMover(db: Db, world: AppLifecycleWorld, day = '2027-05-03') {
  async function made(state: string, typeKey = 'BP', core = false): Promise<string> {
    const { applicationId } = await makeApplication(db, world, { state }, at(day), typeKey)
    if (core) {
      await db
        .update(applications)
        .set({ lifecycleKey: null, lifecycleVersion: null })
        .where(eq(applications.id, applicationId))
    }
    return applicationId
  }

  async function move(
    id: string,
    actor: AnyActor,
    patch: Partial<ApplicationMoveRequest> & Pick<ApplicationMoveRequest, 'purpose' | 'coreTarget'>,
    on: string = day,
  ) {
    const [row] = await db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, id))
    return await db.transaction((tx) =>
      moveApplication(
        tx,
        actor,
        {
          applicationId: id,
          expectedRowVersion: row?.rowVersion ?? 0,
          effectiveOn: on as CivilDate,
          ...patch,
        },
        signal,
        at(on),
      ),
    )
  }

  async function addCondition(applicationId: string, userId: string, text: string) {
    await db.insert(applicationConditions).values({
      applicationId,
      code: 'fence',
      textSnapshot: text,
      blocksIssuance: true,
      changedBy: userId,
    })
  }

  async function suspendUnderHold(applicationId: string, holdId: string, actor: Actor) {
    await db.insert(holdPermitActions).values({
      holdId,
      applicationId,
      action: 'suspended',
      actedOn: day as CivilDate,
      actedBy: actor.userId,
    })
    return await move(applicationId, actor, { purpose: 'suspend', coreTarget: 'suspended', holdId })
  }

  return { made, move, addCondition, suspendUnderHold }
}
