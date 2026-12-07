import type { Tx } from '@/db/client'
import type { ConfigPins } from '@/features/config/bindings'
import { resolveClockSetting, resolveSettingVersion } from '@/features/config/resolveSetting'
import { getVersion } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseRow } from '@/features/lifecycle/store/caseRow'
import type { SettingKind } from '@/features/packs/schema/vesting'
import { activeVesting, declaredVestingKinds, vests } from '@/features/vesting/active'
import type { CivilDate } from '@/types/civilDate'

interface Resolving {
  tx: Tx
  ref: CaseRef
  on: CivilDate
  signal: AbortSignal
}

async function chosenFor(r: Resolving, kind: SettingKind, pinnedId: string): Promise<string> {
  const pinned = await getVersion(r.tx, pinnedId, r.signal)
  if (pinned === null) return pinnedId
  const chosen = await resolveSettingVersion(r.tx, r.ref, kind, pinned.key, r.on, r.signal)
  return chosen?.id ?? pinnedId
}

async function chosenSettings(
  r: Resolving,
  settings: Record<string, string | null>,
): Promise<Record<string, string | null>> {
  const chosen: Record<string, string | null> = {}
  for (const [key, pinned] of Object.entries(settings)) {
    const resolved = await resolveClockSetting(r.tx, r.ref, { key, scoped: true }, r.on, r.signal)
    chosen[key] = resolved === null ? pinned : (resolved.version?.id ?? null)
  }
  return chosen
}

async function chosenList(r: Resolving, kind: SettingKind, ids: readonly string[]) {
  const chosen: string[] = []
  for (const id of ids) chosen.push(await chosenFor(r, kind, id))
  return chosen
}

async function overlay(
  r: Resolving,
  pins: ConfigPins,
  vested: ReadonlySet<SettingKind>,
): Promise<Partial<ConfigPins>> {
  const single = async (kind: SettingKind, id: string) =>
    vested.has(kind) ? await chosenFor(r, kind, id) : id
  return {
    applicationType: await single('application_type', pins.applicationType),
    form: await single('form', pins.form),
    feeSchedule: await single('fee_schedule', pins.feeSchedule),
    conditionLibrary: await single('condition_library', pins.conditionLibrary),
    checklists: vested.has('inspection_checklist')
      ? await chosenList(r, 'inspection_checklist', pins.checklists)
      : pins.checklists,
    templates: vested.has('template')
      ? await chosenList(r, 'template', pins.templates)
      : pins.templates,
    ...(vested.has('clock_setting') && pins.settings !== undefined
      ? { settings: await chosenSettings(r, pins.settings) }
      : {}),
  }
}

export async function settingVersionsFor(
  tx: Tx,
  row: CaseRow,
  on: CivilDate,
  signal: AbortSignal,
): Promise<Record<string, unknown>> {
  if (row.ref.kind !== 'application' || declaredVestingKinds().length === 0) {
    return row.settingVersions
  }
  const records = await activeVesting(tx, row.ref, on)
  if (records.length === 0) return row.settingVersions
  const kinds = new Set(records.flatMap((r) => settingKindsVestedBy(r)))
  if (kinds.size === 0) return row.settingVersions
  const pins = row.settingVersions as unknown as ConfigPins
  return {
    ...row.settingVersions,
    ...(await overlay({ tx, ref: row.ref, on, signal }, pins, kinds)),
  }
}

const PINNED_KINDS: readonly SettingKind[] = [
  'application_type',
  'form',
  'fee_schedule',
  'condition_library',
  'inspection_checklist',
  'template',
  'clock_setting',
]

function settingKindsVestedBy(record: Parameters<typeof vests>[0]): SettingKind[] {
  return PINNED_KINDS.filter((k) => vests(record, k))
}
