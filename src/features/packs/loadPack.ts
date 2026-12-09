import type { z } from 'zod'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { activePack } from '@/features/packs/registry'
import {
  type PackManifest,
  type PackManifestData,
  PackManifestSchema,
  PackPartsSchema,
  type PackRule,
  packPartsOf,
  type StatePack,
} from '@/features/packs/schema'
import { loadPartIssues } from '@/features/packs/schema/packPartIssues'

export type Pack = PackManifestData

const parsedByManifest = new WeakMap<PackManifest, Pack>()
const checkedParts = new WeakSet<StatePack>()

function invalid(issues: string[]): AppError {
  return new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', { issues })
}

function packInvalid(error: z.ZodError): AppError {
  return invalid(error.issues.map((i) => `${i.path.join('.')}: ${i.message}`))
}

function parseParts(pack: StatePack): void {
  const parsed = PackPartsSchema.safeParse(packPartsOf(pack))
  if (!parsed.success) throw packInvalid(parsed.error)
}

function crossCheckParts(pack: StatePack, manifest: Pack): void {
  const issues = loadPartIssues(manifest, pack)
  if (issues.length > 0) throw invalid(issues.map((i) => `${i.path.join('.')}: ${i.message}`))
}

function parsedManifest(pack: StatePack): Pack {
  const cached = parsedByManifest.get(pack.manifest)
  if (cached !== undefined) return cached
  const parsed = PackManifestSchema.safeParse(pack.manifest)
  if (!parsed.success) throw packInvalid(parsed.error)
  parsedByManifest.set(pack.manifest, parsed.data)
  return parsed.data
}

export function loadPack(): Pack {
  const pack = activePack()
  if (checkedParts.has(pack)) return parsedManifest(pack)
  parseParts(pack)
  const manifest = parsedManifest(pack)
  crossCheckParts(pack, manifest)
  checkedParts.add(pack)
  return manifest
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
