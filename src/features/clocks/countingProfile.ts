import { AppError, ErrorIds } from '@/constants/errorIds'
import type { CountingPolicy, StatePack } from '@/features/packs/schema'

export type CountingProfiles = Readonly<Record<string, CountingPolicy>>

export function policyFor(
  pack: Pick<StatePack, 'counting' | 'countingProfiles'>,
  profile: string | null | undefined,
): CountingPolicy {
  if (profile === null || profile === undefined) return pack.counting
  const named = pack.countingProfiles?.[profile]
  if (named === undefined) {
    throw new AppError(
      ErrorIds.PACK_INVALID,
      'A clock names a counting profile the pack does not declare',
      {
        profile,
      },
    )
  }
  return named
}
