import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { XX_MAP_AMENDMENT } from './mapAmendment'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('xx map amendment lifecycle', () => {
  it('declares a valid manifest', () => expect(issuesOf(XX_MAP_AMENDMENT.manifest)).toEqual([]))
})
