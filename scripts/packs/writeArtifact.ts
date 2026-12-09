import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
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

type Planned = { label: string; target: string; text: string; previous: string | null }

function planned(root: string, id: string, source: PackSourceInput): Planned[] {
  const file = (name: string, text: string): Planned => {
    const target = path.join(root, 'packs', id, name)
    return { label: `packs/${id}/${name}`, target, text, previous: null }
  }
  return [file(ARTIFACT, artifactText(source)), file(DECLARATION, DECLARATION_TEXT)]
}

function failure(file: Planned, error: unknown): string {
  return `${file.label}: ${error instanceof Error ? error.message : String(error)}`
}

function restore(written: readonly Planned[]): void {
  for (const file of written) {
    if (file.previous === null) unlinkSync(file.target)
    else writeFileSync(file.target, file.previous)
  }
}

export function writeArtifacts(
  root: string,
  sources: readonly (readonly [string, PackSourceInput])[],
): string[] {
  const files = sources.flatMap(([id, source]) => planned(root, id, source))
  for (const file of files) {
    try {
      file.previous = existsSync(file.target) ? readFileSync(file.target, 'utf8') : null
    } catch (error) {
      return [failure(file, error)]
    }
  }
  const written: Planned[] = []
  for (const file of files) {
    try {
      mkdirSync(path.dirname(file.target), { recursive: true })
      writeFileSync(file.target, file.text)
      written.push(file)
    } catch (error) {
      restore(written)
      return [failure(file, error)]
    }
  }
  return []
}
