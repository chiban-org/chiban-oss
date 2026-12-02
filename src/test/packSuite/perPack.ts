import { AppError, ErrorIds } from '@/constants/errorIds'
import { type SuitePack, suiteCases } from '@/test/packSuite/suitePacks'

export const NOT_APPLICABLE = Object.freeze({ notApplicable: true as const })
export type NotApplicable = typeof NOT_APPLICABLE

export interface PerPack<T> {
  readonly name: string
  readonly entries: ReadonlyMap<string, T | NotApplicable>
}

export function perPack<T>(
  name: string,
  entries: readonly (readonly [string, T | NotApplicable])[],
): PerPack<T> {
  return { name, entries: new Map(entries) }
}

export function packEntry<T>(map: PerPack<T>, packId: string): T | null {
  const entry = map.entries.get(packId)
  if (entry === undefined) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `${map.name} has no entry for pack ${packId}. Add one, or NOT_APPLICABLE where the scenario does not apply to the pack.`,
    )
  }
  return entry === NOT_APPLICABLE ? null : (entry as T)
}

export function requiredPackEntry<T>(map: PerPack<T>, packId: string): T {
  const entry = packEntry(map, packId)
  if (entry === null) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `${map.name} marks pack ${packId} not applicable, but every pack needs an entry.`,
    )
  }
  return entry
}

export function suiteCasesWith<T>(map: PerPack<T>): (readonly [string, SuitePack, T])[] {
  return suiteCases().flatMap(([id, suite]) => {
    const entry = packEntry(map, suite.scenarios.packId)
    return entry === null ? [] : [[id, suite, entry] as const]
  })
}
