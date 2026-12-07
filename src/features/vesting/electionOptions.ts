import { and, asc, eq, inArray } from 'drizzle-orm'
import { configVersions } from '@/db/schema'
import { pinnedKeysOf } from '@/features/config/resolveSetting'
import type { ConfigVersionRow } from '@/features/config/store'
import type { SettingKind } from '@/features/packs/schema/vesting'
import { formatCivilDate } from '@/lib/formatDate'
import { isActiveOn, vestingKindOf, vestingRecordsOf, vests } from './active'
import { boundClockSettingKeys } from './boundSettings'
import { CONFIG_KIND_OF, type Electing, versionProblem } from './electionChoices'
import { inForceFrom } from './modes'

export interface ElectionOption {
  value: string
  label: string
}

async function candidateVersions(e: Electing, kind: SettingKind): Promise<ConfigVersionRow[]> {
  const configKind = CONFIG_KIND_OF.get(kind)
  if (configKind === undefined || kind === 'local_options') return []
  const keys =
    kind === 'clock_setting'
      ? await boundClockSettingKeys(e.db, e.ref, e.signal)
      : await pinnedKeysOf(e.db, e.ref, kind, e.signal)
  if (keys.length === 0) return []
  return await e.db
    .select()
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, configKind),
        inArray(configVersions.status, ['published', 'superseded']),
        inArray(configVersions.key, keys),
      ),
    )
    .orderBy(asc(configVersions.key), asc(configVersions.version))
}

export async function electionOptions(e: Electing, kind: SettingKind): Promise<ElectionOption[]> {
  const records = (await vestingRecordsOf(e.db, e.ref)).filter(
    (r) => isActiveOn(r, e.on) && vests(r, kind),
  )
  const options: ElectionOption[] = records.map((r) => ({
    value: r.id,
    label: `${vestingKindOf(r.vestingKind)?.label ?? r.vestingKind}, vested ${formatCivilDate(r.fixedOn)}`,
  }))
  for (const version of await candidateVersions(e, kind)) {
    if ((await versionProblem(e, kind, version.id)) !== null) continue
    options.push({
      value: version.id,
      label: `Version ${version.version}, in force from ${formatCivilDate(inForceFrom(version))}`,
    })
  }
  return options
}
