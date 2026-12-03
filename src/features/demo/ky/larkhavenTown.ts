import type { Db } from '@/db/client'
import { demoUsers, seedTownAndUsers } from '@/features/demo/demoUsers'

export const LARKHAVEN = {
  name: 'City of Larkhaven',
  stateCode: 'KY',
  county: 'Tessaly County',
  addressLines: ['Larkhaven City Hall', '210 Main Street', 'Larkhaven, KY 40000'],
} as const

export async function seedLarkhavenBase(db: Db, signal: AbortSignal) {
  signal.throwIfAborted()
  return await seedTownAndUsers(
    db,
    { name: LARKHAVEN.name, stateCode: LARKHAVEN.stateCode, users: demoUsers() },
    signal,
  )
}
