import { sql } from 'drizzle-orm'
import type { Tx } from '@/db/client'

const OFFICE_CLOSURES_KEY = sql`hashtext('office_closures')`

export async function lockClosuresExclusive(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${OFFICE_CLOSURES_KEY})`)
}

export async function lockClosuresShared(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(${OFFICE_CLOSURES_KEY})`)
}
