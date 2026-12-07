import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { blockedOrSettled } from '@/test/lockWait'

function sharedThenUpdated(db: Db, applicationId: string) {
  let shared: () => void = () => undefined
  const holdsShare = new Promise<void>((resolve) => {
    shared = resolve
  })
  let upgrade: () => void = () => undefined
  const upgraded = new Promise<void>((resolve) => {
    upgrade = resolve
  })
  const done = db.transaction(async (tx) => {
    await tx.execute(sql`select id from applications where id = ${applicationId} for key share`)
    shared()
    await upgraded
    await tx.execute(sql`select id from applications where id = ${applicationId} for update`)
  })
  return {
    holdsShare,
    upgrade: () => {
      upgrade()
      return done
    },
  }
}

function causeOf(reason: unknown): string {
  const cause = reason instanceof Error ? reason.cause : undefined
  return cause instanceof Error ? cause.message : String(reason)
}

export interface KeyShareRace {
  waited: 'blocked' | 'settled'
  statuses: string[]
  failure: string
  voted: unknown
}

export async function voteBesideKeyShare(
  db: Db,
  applicationId: string,
  vote: () => Promise<unknown>,
): Promise<KeyShareRace> {
  const other = sharedThenUpdated(db, applicationId)
  await other.holdsShare
  const voting = vote()
  const waited = await blockedOrSettled(db, voting)
  const [upgraded, voted] = await Promise.allSettled([other.upgrade(), voting])
  const failed = [upgraded, voted].find((s) => s.status === 'rejected')
  return {
    waited,
    statuses: [upgraded.status, voted.status],
    failure: failed === undefined ? '' : causeOf(failed.reason),
    voted: voted.status === 'fulfilled' ? voted.value : undefined,
  }
}
