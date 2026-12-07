import { and, eq, inArray } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx } from '@/db/client'
import { applications, configVersions } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigPins } from '@/features/config/bindings'
import { SETTING_KINDS } from '@/features/config/settingKinds'
import {
  type ConfigVersionRow,
  getPublished,
  getPublishedAsOf,
  getVersion,
} from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { SettingKind } from '@/features/packs/schema/vesting'
import {
  declaredVestingKinds,
  type VestingRecordRow,
  vestedRecord,
  vestingKindOf,
} from '@/features/vesting/active'
import { electionInForce } from '@/features/vesting/elections'
import { type ClockSides, lowerClockVersion } from '@/features/vesting/lowerClock'
import { lowerSetting, modeOf, type VersionChoice, versionsFor } from '@/features/vesting/modes'
import { vestedUnitsOf } from '@/features/vesting/vestedQuantity'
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

export interface SettingChoice {
  versions: VersionChoice
  quantity: { field: string; vestedUnits: number } | null
}

interface SettingAt {
  kind: SettingKind
  key: string
  at: CivilDate
}

type Vested =
  | { vested: false }
  | { vested: true; version: null; clockSides?: ClockSides }
  | { vested: true; version: ConfigVersionRow; choice: SettingChoice; clockSides?: ClockSides }

async function vestedChoice(
  db: DbOrTx,
  ref: CaseRef,
  setting: SettingAt,
  signal: AbortSignal,
): Promise<Vested> {
  const first = await vestedRecord(db, ref, setting.kind, setting.at)
  if (first === null) return { vested: false }
  const elected = await electionInForce(db, ref, setting, signal)
  if (elected?.by === 'version') {
    const version = elected.version
    return { vested: true, version, choice: { versions: { use: version }, quantity: null } }
  }
  return await recordChoice(db, elected?.by === 'record' ? elected.record : first, setting, signal)
}

export async function recordChoice(
  db: DbOrTx,
  record: VestingRecordRow,
  setting: SettingAt,
  signal: AbortSignal,
): Promise<Vested> {
  const configKind = SETTING_KINDS[setting.kind].configKind
  const version = await getPublishedAsOf(
    db,
    configKind,
    setting.key,
    record.fixedOn as CivilDate,
    signal,
  )
  const mode = modeOf(vestingKindOf(record.vestingKind), setting.kind)
  const clockSides =
    mode.mode === 'lower_of' && setting.kind === 'clock_setting'
      ? {
          clockSides: {
            vested: version,
            current: await getPublishedAsOf(db, configKind, setting.key, setting.at, signal),
          },
        }
      : {}
  if (version === null) return { vested: true, version: null, ...clockSides }
  if (mode.mode === 'as_of') {
    return { vested: true, version, choice: { versions: { use: version }, quantity: null } }
  }
  const current =
    (await getPublishedAsOf(db, configKind, setting.key, setting.at, signal)) ?? version
  const versions = versionsFor(mode, version, current, setting.at)
  const quantity =
    mode.mode === 'vested_quantity'
      ? {
          field: mode.quantityField,
          vestedUnits: await vestedUnitsOf(db, record, mode.quantityField),
        }
      : null
  return { vested: true, version, choice: { versions, quantity }, ...clockSides }
}

function oneVersion(versions: VersionChoice, kind: SettingKind): ConfigVersionRow {
  if ('use' in versions) return versions.use
  if ('split' in versions) return versions.split.vested
  const [vested, current] = versions.lowerOf
  return kind === 'clock_setting' ? lowerSetting(vested, current) : vested
}

export async function resolveClockSetting(
  db: DbOrTx,
  ref: CaseRef,
  setting: { key: string; scoped: boolean },
  at: CivilDate,
  signal: AbortSignal,
): Promise<ResolvedClockSetting | null> {
  const found = await caseSettingsOf(db, ref, signal)
  if (found === null) return null
  const vested = await vestedChoice(
    db,
    ref,
    { kind: 'clock_setting', key: setting.key, at },
    signal,
  )
  const version = !vested.vested
    ? await clockSettingOf(db, found.pins, setting, signal)
    : vested.clockSides !== undefined
      ? lowerClockVersion(vested.clockSides, setting, found.applicationTypeKey)
      : vested.version === null
        ? null
        : oneVersion(vested.choice.versions, 'clock_setting')
  return { version, applicationTypeKey: found.applicationTypeKey }
}

async function declaredVersion(
  db: DbOrTx,
  ref: CaseRef,
  kind: Exclude<SettingKind, 'local_options'>,
  key: string,
  signal: AbortSignal,
): Promise<ConfigVersionRow | null> {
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

export async function resolveSettingChoice(
  db: DbOrTx,
  ref: CaseRef,
  kind: SettingKind,
  key: string,
  at: CivilDate,
  signal: AbortSignal,
): Promise<SettingChoice | null> {
  if (kind === 'local_options') {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      'Local options are captured by value at submission; read the case snapshot',
      { caseKind: ref.kind, caseId: ref.id },
    )
  }
  const vested = await vestedChoice(db, ref, { kind, key, at }, signal)
  if (vested.vested && vested.version !== null) return vested.choice
  if (vested.vested && kind === 'clock_setting') return null
  const declared = await declaredVersion(db, ref, kind, key, signal)
  return declared === null ? null : { versions: { use: declared }, quantity: null }
}

export async function resolveSettingVersion(
  db: DbOrTx,
  ref: CaseRef,
  kind: SettingKind,
  key: string,
  at: CivilDate,
  signal: AbortSignal,
): Promise<ConfigVersionRow | null> {
  const choice = await resolveSettingChoice(db, ref, kind, key, at, signal)
  return choice === null ? null : oneVersion(choice.versions, kind)
}

export async function pinnedKeysOf(
  db: DbOrTx,
  ref: CaseRef,
  kind: Exclude<SettingKind, 'local_options' | 'clock_setting'>,
  signal: AbortSignal,
): Promise<string[]> {
  const found = await caseSettingsOf(db, ref, signal)
  if (found === null) return []
  const keys: string[] = []
  for (const id of pinnedIds(found.pins, kind)) {
    const version = await getVersion(db, id, signal)
    if (version !== null) keys.push(version.key)
  }
  return keys
}
