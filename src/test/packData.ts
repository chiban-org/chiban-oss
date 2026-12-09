import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  AbutterParams,
  Lifecycle,
  PackRule,
  ProceedingClassification,
  StarterBundle,
  StatePack,
} from '@/features/packs/schema'

function found<T>(item: T | undefined, thing: string, key: string, pack: StatePack): T {
  if (item === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no ${thing} ${key} in ${pack.manifest.id}`)
  }
  return item
}

function highest<T extends { version: number }>(
  items: readonly T[],
  version?: number,
): T | undefined {
  if (version !== undefined) return items.find((i) => i.version === version)
  return items.reduce<T | undefined>(
    (best, i) => (best === undefined || i.version > best.version ? i : best),
    undefined,
  )
}

export function packRule(pack: StatePack, key: string, version?: number): PackRule {
  const matches = pack.manifest.rules.filter((r) => r.key === key)
  return found(highest(matches, version), 'rule', key, pack)
}

export function packStarter(pack: StatePack, applicationTypeKey: string): StarterBundle {
  return found(
    pack.starters.find((s) => s.applicationType.key === applicationTypeKey),
    'starter',
    applicationTypeKey,
    pack,
  )
}

export function packClassification(pack: StatePack, key: string): ProceedingClassification {
  return found(
    pack.manifest.classifications.find((c) => c.key === key),
    'classification',
    key,
    pack,
  )
}

export function packLifecycle(pack: StatePack, key: string, version?: number): Lifecycle {
  const matches = (pack.manifest.lifecycles ?? []).filter((l) => l.key === key)
  return found(highest(matches, version), 'lifecycle', key, pack)
}

export function packAbutterParams(pack: StatePack, key: string): AbutterParams {
  return found(
    pack.manifest.abutterParams.find((p) => p.key === key),
    'abutter params',
    key,
    pack,
  )
}
