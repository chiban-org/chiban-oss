import { and, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { applications, configVersions } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigPins } from '@/features/config/bindings'
import { SETTING_KINDS } from '@/features/config/settingKinds'
import { type ConfigVersionRow, getPublished, getVersion } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { SettingKind } from '@/features/packs/schema/vesting'
import type { CivilDate } from '@/types/civilDate'

type CreationKind = Exclude<SettingKind, 'local_options' | 'clock_setting'>

interface CaseSettings {
  pins: ConfigPins
  applicationTypeKey: string
}

async function caseSettingsOf(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<CaseSettings | null> {
  signal.throwIfAborted()
  if (ref.kind !== 'application') return null
  const [row] = await db
    .select({ pins: applications.configPins })
    .from(applications)
    .where(eq(applications.id, ref.id))
  if (row === undefined) return null
  const pins = row.pins as ConfigPins
  const type = await getVersion(db, pins.applicationType, signal)
  if (type === null) return null
  return { pins, applicationTypeKey: (type.body as ApplicationTypeBody).key }
}

function pinnedIds(pins: ConfigPins, kind: CreationKind): string[] {
  switch (kind) {
    case 'application_type':
      return [pins.applicationType]
    case 'form':
      return [pins.form]
    case 'fee_schedule':
      return [pins.feeSchedule]
    case 'condition_library':
      return [pins.conditionLibrary]
    case 'inspection_checklist':
      return pins.checklists
    case 'template':
      return pins.templates
  }
}

async function pinnedAtCreation(
  db: DbOrTx,
  pins: ConfigPins,
  kind: CreationKind,
  key: string,
): Promise<ConfigVersionRow | null> {
  const ids = pinnedIds(pins, kind)
  if (ids.length === 0) return null
  const [row] = await db
    .select()
    .from(configVersions)
    .where(
      and(
        inArray(configVersions.id, ids),
        eq(configVersions.kind, SETTING_KINDS[kind].configKind),
        eq(configVersions.key, key),
      ),
    )
  return row ?? null
}

async function clockSettingOf(
  db: DbOrTx,
  pins: ConfigPins | null,
  setting: { key: string; scoped: boolean },
  signal: AbortSignal,
): Promise<ConfigVersionRow | null> {
  const settings = pins?.settings
  if (setting.scoped && settings !== undefined && Object.hasOwn(settings, setting.key)) {
    const pinned = settings[setting.key] ?? null
    return pinned === null ? null : await getVersion(db, pinned, signal)
  }
  return await getPublished(db, 'town_rule_setting', setting.key, signal)
}

export interface ResolvedClockSetting {
  version: ConfigVersionRow | null
  applicationTypeKey: string
}

export async function resolveClockSetting(
  db: DbOrTx,
  ref: CaseRef,
  setting: { key: string; scoped: boolean },
  _at: CivilDate,
  signal: AbortSignal,
): Promise<ResolvedClockSetting | null> {
  const found = await caseSettingsOf(db, ref, signal)
  if (found === null) return null
  return {
    version: await clockSettingOf(db, found.pins, setting, signal),
    applicationTypeKey: found.applicationTypeKey,
  }
}

export async function resolveSettingVersion(
  db: DbOrTx,
  ref: CaseRef,
  kind: SettingKind,
  key: string,
  _at: CivilDate,
  signal: AbortSignal,
): Promise<ConfigVersionRow | null> {
  if (kind === 'local_options') {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      'Local options are captured by value at submission; read the case snapshot',
      { caseKind: ref.kind, caseId: ref.id },
    )
  }
  const found = await caseSettingsOf(db, ref, signal)
  if (kind === 'clock_setting') {
    const scoped = found?.pins.settings !== undefined && Object.hasOwn(found.pins.settings, key)
    return await clockSettingOf(db, found?.pins ?? null, { key, scoped }, signal)
  }
  if (found === null) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'This case has no setting pins', {
      caseKind: ref.kind,
      caseId: ref.id,
    })
  }
  return await pinnedAtCreation(db, found.pins, kind, key)
}
