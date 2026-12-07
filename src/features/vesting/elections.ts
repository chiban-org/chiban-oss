import { and, desc, eq, gt, inArray, isNull, lte, or } from 'drizzle-orm'
import { z } from 'zod'
import type { DbOrTx } from '@/db/client'
import { caseEvents, caseTransitions } from '@/db/schema'
import { SETTING_KINDS as SETTING_CONFIG } from '@/features/config/settingKinds'
import { type ConfigVersionRow, getVersion } from '@/features/config/store'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { pinnedLifecycle, transitionOf } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack } from '@/features/packs/loadPack'
import { SETTING_KINDS, type SettingKind } from '@/features/packs/schema/vesting'
import type { CivilDate } from '@/types/civilDate'
import { isActiveOn, type VestingRecordRow, vestingRecordsOf, vests } from './active'

export const ELECT_VERSION_STEP = 'elect_version'

export const ElectionChoiceSchema = z.strictObject({
  setting_kind: z.enum(SETTING_KINDS),
  vesting_record_id: z.uuid().optional(),
  config_version_id: z.uuid().optional(),
})

export type ElectionChoice = z.infer<typeof ElectionChoiceSchema>

export type Elected =
  | { by: 'record'; record: VestingRecordRow }
  | { by: 'version'; version: ConfigVersionRow }

type ElectionRow = typeof caseTransitions.$inferSelect

async function latestElection(
  db: DbOrTx,
  ref: CaseRef,
  at: CivilDate,
): Promise<ElectionRow | null> {
  const [row] = await db
    .select()
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.stepType, ELECT_VERSION_STEP),
        isNull(caseTransitions.supersededBy),
        lte(caseTransitions.effectiveOn, at),
      ),
    )
    .orderBy(desc(caseTransitions.effectiveOn), desc(caseTransitions.seq))
    .limit(1)
  return row ?? null
}

function reopenedByOf(row: ElectionRow): string[] {
  const lifecycle = pinnedLifecycle(loadPack(), row.lifecycleKey, row.lifecycleVersion)
  const action = transitionOf(lifecycle, row.transitionKey)?.action
  const listed = action?.type === ELECT_VERSION_STEP ? action.reopenedBy : undefined
  return Array.isArray(listed) ? (listed as string[]) : []
}

async function reopened(db: DbOrTx, row: ElectionRow, at: CivilDate): Promise<boolean> {
  const keys = reopenedByOf(row)
  if (keys.length === 0) return false
  const [event] = await db
    .select({ id: caseEvents.id })
    .from(caseEvents)
    .leftJoin(caseTransitions, eq(caseTransitions.id, caseEvents.sourceId))
    .where(
      and(
        eq(caseEvents.caseKind, row.caseKind),
        eq(caseEvents.caseId, row.caseId),
        inArray(caseEvents.eventKey, keys),
        lte(caseEvents.effectiveOn, at),
        or(
          gt(caseTransitions.seq, row.seq),
          and(isNull(caseTransitions.id), gt(caseEvents.recordedAt, row.recordedAt)),
        ),
      ),
    )
    .limit(1)
  return event !== undefined
}

export function choicesOf(payload: Record<string, unknown>): ElectionChoice[] {
  const parsed = z.array(ElectionChoiceSchema).safeParse(payload.choices)
  return parsed.success ? parsed.data : []
}

async function electedFor(
  db: DbOrTx,
  ref: CaseRef,
  choice: ElectionChoice,
  setting: { kind: SettingKind; key: string; at: CivilDate; signal: AbortSignal },
): Promise<Elected | null> {
  if (choice.vesting_record_id !== undefined) {
    const record = (await vestingRecordsOf(db, ref)).find((r) => r.id === choice.vesting_record_id)
    const holds =
      record !== undefined && isActiveOn(record, setting.at) && vests(record, setting.kind)
    return holds ? { by: 'record', record } : null
  }
  if (choice.config_version_id === undefined) return null
  const version = await getVersion(db, choice.config_version_id, setting.signal)
  const fits =
    version !== null &&
    version.kind === SETTING_CONFIG[setting.kind].configKind &&
    version.key === setting.key
  return fits ? { by: 'version', version } : null
}

export async function electionInForce(
  db: DbOrTx,
  ref: CaseRef,
  setting: { kind: SettingKind; key: string; at: CivilDate },
  signal: AbortSignal,
): Promise<Elected | null> {
  const row = await latestElection(db, ref, setting.at)
  if (row === null || (await reopened(db, row, setting.at))) return null
  const choice = choicesOf(row.payload as Record<string, unknown>).find(
    (c) => c.setting_kind === setting.kind,
  )
  return choice === undefined ? null : await electedFor(db, ref, choice, { ...setting, signal })
}
