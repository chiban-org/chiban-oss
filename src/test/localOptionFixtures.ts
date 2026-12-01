import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { LocalOptionValue } from '@/features/packs/schema'
import { saveAndPublish } from '@/test/configFixtures'

export async function publishLocalOptions(
  db: Db,
  admin: Actor,
  values: Record<string, LocalOptionValue>,
  facts: Record<string, number | null> = {},
): Promise<void> {
  await saveAndPublish(db, admin, 'local_options', 'default', { key: 'default', values, facts })
}
