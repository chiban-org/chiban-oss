import type { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { activePack } from '@/features/packs/registry'
import {
  type PackManifest,
  type PackManifestData,
  PackManifestSchema,
  PackPartsSchema,
  type PackRule,
  type StatePack,
} from '@/features/packs/schema'
import { countingProfileIssues } from '@/features/packs/schema/countingProfiles'

export type Pack = PackManifestData

const parsedByManifest = new WeakMap<PackManifest, Pack>()
const checkedParts = new WeakSet<StatePack>()

function packInvalid(error: z.ZodError): AppError {
  return new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', {
    issues: error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
  })
}

function checkParts(pack: StatePack): void {
  if (checkedParts.has(pack)) return
  const parts = {
    counting: pack.counting,
    countingProfiles: pack.countingProfiles,
    labels: pack.labels,
    portal: pack.portal,
  }
  const parsed = PackPartsSchema.safeParse(parts)
  if (!parsed.success) throw packInvalid(parsed.error)
  const issues = countingProfileIssues(pack)
  if (issues.length > 0) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', { issues })
  }
  checkedParts.add(pack)
}

export function loadPack(): Pack {
  const pack = activePack()
  checkParts(pack)
  const cached = parsedByManifest.get(pack.manifest)
  if (cached !== undefined) return cached
  const parsed = PackManifestSchema.safeParse(pack.manifest)
  if (!parsed.success) throw packInvalid(parsed.error)
  parsedByManifest.set(pack.manifest, parsed.data)
  return parsed.data
}

export function ruleByKey(pack: Pack, key: string, version?: number): PackRule {
  const candidates = pack.rules.filter(
    (r) => r.key === key && (version === undefined || r.version === version),
  )
  const best = candidates.reduce<PackRule | null>(
    (acc, r) => (acc === null || r.version > acc.version ? r : acc),
    null,
  )
  if (best === null) {
    throw new AppError(ErrorIds.PACK_UNKNOWN_RULE, 'No such pack rule', { key, version })
  }
  return best
}
