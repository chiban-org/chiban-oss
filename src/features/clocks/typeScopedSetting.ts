import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { scopedSettingKeys, townValueFromBody } from '@/features/clocks/scopedKeys'
import { type ConfigPins, effectiveBindings } from '@/features/config/bindings'
import { getPublished, getVersion } from '@/features/config/store'
import type { Pack } from '@/features/packs/loadPack'

export interface ScopedSettingInput {
  settingKey: string
  applicationTypeKey: string
  pinnedVersionId: string | null
}

export async function publishedSettingValue(
  db: DbOrTx,
  settingKey: string,
  signal: AbortSignal,
): Promise<number | undefined> {
  const published = await getPublished(db, 'town_rule_setting', settingKey, signal)
  return (published?.body as { value: number } | undefined)?.value
}

export async function scopedSettingValue(
  db: DbOrTx,
  input: ScopedSettingInput,
  signal: AbortSignal,
): Promise<number | undefined> {
  const version =
    input.pinnedVersionId === null
      ? await getPublished(db, 'town_rule_setting', input.settingKey, signal)
      : await getVersion(db, input.pinnedVersionId, signal)
  return townValueFromBody(version?.body, 'application_type', input.applicationTypeKey)
}

export async function settingValueForCase(
  db: DbOrTx,
  input: { settingKey: string; scoped: boolean; applicationId: string | undefined },
  signal: AbortSignal,
): Promise<number | undefined> {
  if (!input.scoped || input.applicationId === undefined) {
    return await publishedSettingValue(db, input.settingKey, signal)
  }
  const app = await loadApplicationContext(db, input.applicationId, signal)
  if (app === null) return await publishedSettingValue(db, input.settingKey, signal)
  const pinned = app.pins.settings?.[input.settingKey]
  if (pinned === null) return undefined
  return await scopedSettingValue(
    db,
    {
      settingKey: input.settingKey,
      applicationTypeKey: app.typeBody.key,
      pinnedVersionId: pinned ?? null,
    },
    signal,
  )
}

export async function pinScopedSettings(
  tx: Tx,
  app: ApplicationContext,
  pack: Pack,
  signal: AbortSignal,
): Promise<void> {
  const settings: Record<string, string | null> = {}
  for (const key of scopedSettingKeys(pack, effectiveBindings(app.typeBody, pack))) {
    const published = await getPublished(tx, 'town_rule_setting', key, signal)
    settings[key] = published?.id ?? null
  }
  if (Object.keys(settings).length === 0) return
  const pins: ConfigPins = { ...app.pins, settings }
  await tx.update(applications).set({ configPins: pins }).where(eq(applications.id, app.id))
}
