import type { DbOrTx } from '@/db/client'
import { townSettingValue } from '@/features/clocks/resolvedLength'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { NoticeRequirementRule } from '@/features/packs/schema'

export async function townLeads(
  tx: DbOrTx,
  requirements: NoticeRequirementRule[],
  signal: AbortSignal,
): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  const pack = loadPack()
  for (const key of new Set(requirements.map((r) => r.leadRuleKey))) {
    const lead = ruleByKey(pack, key)
    const settingKey =
      lead.kind === 'clock' && 'fromSetting' in lead.length ? lead.length.fromSetting : key
    const value = await townSettingValue(tx, settingKey, signal)
    if (value !== undefined) out[key] = value
  }
  return out
}
