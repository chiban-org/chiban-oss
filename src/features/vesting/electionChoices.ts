import { and, asc, eq, isNotNull, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { pinnedKeysOf } from '@/features/config/resolveSetting'
import { SETTING_KINDS as SETTING_CONFIG } from '@/features/config/settingKinds'
import { type ConfigVersionRow, getPublishedAsOf, getVersion } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, stateOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import type { SettingKind } from '@/features/packs/schema/vesting'
import type { CivilDate } from '@/types/civilDate'
import {
  isActiveOn,
  type VestingRecordRow,
  vestedRecord,
  vestingKindOf,
  vestingRecordsOf,
  vests,
} from './active'
import { boundClockSettingKeys } from './boundSettings'
import type { ElectionChoice } from './elections'
import { inForceFrom } from './modes'

export type ElectionProblem =
  | 'election_choice_invalid'
  | 'election_record_not_active'
  | 'election_not_vested'
  | 'election_version_out_of_range'
  | 'election_not_opted_in'

export interface Electing {
  db: DbOrTx
  ref: CaseRef
  on: CivilDate
  signal: AbortSignal
}

export async function firstDecidedOn(db: DbOrTx, ref: CaseRef): Promise<CivilDate | null> {
  const rows = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        isNull(caseTransitions.supersededBy),
        isNotNull(caseTransitions.toState),
      ),
    )
    .orderBy(asc(caseTransitions.seq))
  const pack = loadPack()
  const decided = rows.find((row) => {
    const lifecycle = pinnedLifecycle(pack, row.lifecycleKey, row.lifecycleVersion)
    return stateOf(lifecycle, row.toState ?? '').category === 'decided'
  })
  return decided === undefined ? null : (decided.effectiveOn as CivilDate)
}

export const CONFIG_KIND_OF = new Map(
  Object.entries(SETTING_CONFIG).map(([k, row]) => [k, row.configKind]),
)

async function keyFits(e: Electing, kind: SettingKind, version: ConfigVersionRow) {
  if (version.kind !== CONFIG_KIND_OF.get(kind) || version.status === 'draft') return false
  if (kind === 'local_options') return true
  const keys =
    kind === 'clock_setting'
      ? await boundClockSettingKeys(e.db, e.ref, e.signal)
      : await pinnedKeysOf(e.db, e.ref, kind, e.signal)
  return keys.includes(version.key)
}

async function laterThanRecord(e: Electing, record: VestingRecordRow, version: ConfigVersionRow) {
  const vested = await getPublishedAsOf(
    e.db,
    version.kind,
    version.key,
    record.fixedOn as CivilDate,
    e.signal,
  )
  return vested?.id !== version.id
}

export async function versionProblem(
  e: Electing,
  kind: SettingKind,
  versionId: string,
): Promise<ElectionProblem | null> {
  const version = await getVersion(e.db, versionId, e.signal)
  if (version === null || !(await keyFits(e, kind, version))) return 'election_choice_invalid'
  const record = await vestedRecord(e.db, e.ref, kind, e.on)
  if (record === null) return 'election_not_vested'
  const from = inForceFrom(version)
  const until = (await firstDecidedOn(e.db, e.ref)) ?? e.on
  if (from < record.fixedOn || from > until) return 'election_version_out_of_range'
  const optedIn = vestingKindOf(record.vestingKind)?.optInLater?.includes(kind) ?? false
  if (!optedIn && (await laterThanRecord(e, record, version))) return 'election_not_opted_in'
  return null
}

async function choiceProblem(e: Electing, choice: ElectionChoice): Promise<ElectionProblem | null> {
  const { vesting_record_id: recordId, config_version_id: versionId } = choice
  if ((recordId === undefined) === (versionId === undefined)) return 'election_choice_invalid'
  if (versionId !== undefined) return await versionProblem(e, choice.setting_kind, versionId)
  const record = (await vestingRecordsOf(e.db, e.ref)).find((r) => r.id === recordId)
  const holds =
    record !== undefined && isActiveOn(record, e.on) && vests(record, choice.setting_kind)
  return holds ? null : 'election_record_not_active'
}

export async function electionProblem(
  e: Electing,
  input: { settings: readonly SettingKind[]; choices: readonly ElectionChoice[] },
): Promise<ElectionProblem | null> {
  const kinds = input.choices.map((c) => c.setting_kind)
  const listed = kinds.every((k) => input.settings.includes(k))
  if (kinds.length === 0 || !listed || new Set(kinds).size !== kinds.length) {
    return 'election_choice_invalid'
  }
  for (const choice of input.choices) {
    const problem = await choiceProblem(e, choice)
    if (problem !== null) return problem
  }
  return null
}

export async function classifyChoice(
  e: Electing,
  kind: SettingKind,
  id: string,
): Promise<ElectionChoice> {
  const records = await vestingRecordsOf(e.db, e.ref)
  return records.some((r) => r.id === id)
    ? { setting_kind: kind, vesting_record_id: id }
    : { setting_kind: kind, config_version_id: id }
}
