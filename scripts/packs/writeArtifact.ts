import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { PackManifestSchema } from '@/features/packs/schema/manifest'
import { type PackSourceInput, PackSourceSchema } from '@/features/packs/source/sourceSchema'

export const ARTIFACT = 'generated/source.json'
const DECLARATION = 'generated/source.d.json.ts'

const DECLARATION_TEXT = `import type { PackSourceInput } from '@/features/packs/source/sourceSchema'

declare const source: PackSourceInput
export default source
`

function inOrder(value: object, order: readonly string[]): Record<string, unknown> {
  const entries = new Map(Object.entries(value))
  const known = order.filter((key) => entries.has(key))
  const rest = [...entries.keys()].filter((key) => !order.includes(key))
  return Object.fromEntries([...known, ...rest].map((key) => [key, entries.get(key)]))
}

export function artifactText(source: PackSourceInput): string {
  const ordered = inOrder(source, Object.keys(PackSourceSchema.shape))
  const manifest = inOrder(source.manifest, Object.keys(PackManifestSchema.shape))
  return `${JSON.stringify({ ...ordered, manifest }, null, 2)}\n`
}

export function writeArtifact(dir: string, source: PackSourceInput): void {
  mkdirSync(path.join(dir, 'generated'), { recursive: true })
  writeFileSync(path.join(dir, ARTIFACT), artifactText(source))
  writeFileSync(path.join(dir, DECLARATION), DECLARATION_TEXT)
}
