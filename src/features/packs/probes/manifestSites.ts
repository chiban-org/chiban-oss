import { loadPack, type Pack } from '@/features/packs/loadPack'
import { withPackForTest } from '@/features/packs/registry'
import { type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'

export function manifestWith(
  patch: Partial<PackManifest>,
  base: PackManifest = XX_LIFECYCLE.manifest,
): PackManifest {
  return { ...base, ...patch }
}

export function manifestIssues(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

export function readLoaded<T>(manifest: PackManifest, read: (pack: Pack) => T): T {
  return withPackForTest({ ...XX_LIFECYCLE, manifest }, () => read(loadPack()))
}
