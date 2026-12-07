import { eq } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationContext } from '@/features/applications/context'
import { scopedSettingKeys, townValueFromBody } from '@/features/clocks/scopedKeys'
import { type ConfigPins, effectiveBindings } from '@/features/config/bindings'
import { resolveClockSetting } from '@/features/config/resolveSetting'
import { getPublished } from '@/features/config/store'
import type { Pack } from '@/features/packs/loadPack'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

export async function publishedSettingValue(
  db: DbOrTx,
  settingKey: string,
  signal: AbortSignal,
): Promise<number | undefined> {
  const published = await getPublished(db, 'town_rule_setting', settingKey, signal)
  return (published?.body as { value: number } | undefined)?.value
}

export interface CaseSettingInput {
  settingKey: string
  scoped: boolean
  applicationId: string | undefined
  at?: CivilDate
}

export async function settingValueForCase(
  db: DbOrTx,
  input: CaseSettingInput,
  signal: AbortSignal,
): Promise<number | undefined> {
  if (input.applicationId === undefined) {
    return await publishedSettingValue(db, input.settingKey, signal)
  }
  const resolved = await resolveClockSetting(
    db,
    { kind: 'application', id: input.applicationId },
    { key: input.settingKey, scoped: input.scoped },
    input.at ?? (await townToday(db, new Date(), signal)),
    signal,
  )
  if (resolved === null) return await publishedSettingValue(db, input.settingKey, signal)
  return townValueFromBody(
    resolved.version?.body,
    input.scoped ? 'application_type' : undefined,
    resolved.applicationTypeKey,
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
