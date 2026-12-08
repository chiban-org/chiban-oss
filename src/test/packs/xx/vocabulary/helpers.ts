import { type PackManifest, PackManifestSchema, type PackRule } from '@/features/packs/schema'

export function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

export function withRuleField(
  manifest: PackManifest,
  ruleKey: string,
  fields: Readonly<Record<string, unknown>>,
): PackManifest {
  return {
    ...manifest,
    rules: manifest.rules.map((r) => (r.key === ruleKey ? { ...r, ...fields } : r)),
  }
}

export function withManifestField(
  manifest: PackManifest,
  fields: Readonly<Record<string, unknown>>,
): PackManifest {
  return { ...manifest, ...fields }
}
