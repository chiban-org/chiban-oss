import { settingDefault } from '@/features/clocks/ruleEngine'
import { townValueFromBody } from '@/features/clocks/scopedKeys'
import type { ConfigVersionRow } from '@/features/config/store'
import { loadPack } from '@/features/packs/loadPack'

export interface ClockSides {
  vested: ConfigVersionRow | null
  current: ConfigVersionRow | null
}

export function lowerClockVersion(
  sides: ClockSides,
  setting: { key: string; scoped: boolean },
  applicationTypeKey: string,
): ConfigVersionRow | null {
  const fallback = settingDefault(loadPack().rules.find((r) => r.key === setting.key) ?? null)
  const valueOf = (version: ConfigVersionRow | null): number =>
    version === null
      ? fallback
      : (townValueFromBody(
          version.body,
          setting.scoped ? 'application_type' : undefined,
          applicationTypeKey,
        ) ?? fallback)
  return valueOf(sides.current) < valueOf(sides.vested) ? sides.current : sides.vested
}
