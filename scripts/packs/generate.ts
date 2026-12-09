import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AppError } from '@/constants/errorIds'
import type { PackSourceInput } from '@/features/packs/source/sourceSchema'
import { loadPackFolder } from './loadPackFolder'
import { ARTIFACT, artifactText, writeArtifact } from './writeArtifact'

export type GenerateResult = { exitCode: 0 | 1; out: string[]; err: string[] }

const PACK_FILE = 'pack.yaml'

export function packFolders(root: string): string[] {
  const packs = path.join(root, 'packs')
  if (!existsSync(packs)) return []
  return readdirSync(packs, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(path.join(packs, entry.name, PACK_FILE)))
    .map((entry) => entry.name)
    .sort()
}

function issuesOf(error: AppError): string[] {
  const issues = error.context.issues
  return Array.isArray(issues) ? issues.map(String) : [error.message]
}

export async function artifactIssues(root: string, id: string): Promise<string[]> {
  const loaded = await loadPackFolder(path.join(root, 'packs', id))
  if (!loaded.ok) return issuesOf(loaded.error)
  const target = path.join(root, 'packs', id, ARTIFACT)
  const current = existsSync(target) ? readFileSync(target, 'utf8') : null
  return current === artifactText(loaded.source)
    ? []
    : [`packs/${id}/${ARTIFACT} is stale; run pnpm packs:generate`]
}

export async function generate(root: string): Promise<GenerateResult> {
  const sources: [string, PackSourceInput][] = []
  const err: string[] = []
  for (const id of packFolders(root)) {
    const loaded = await loadPackFolder(path.join(root, 'packs', id))
    if (loaded.ok) sources.push([id, loaded.source])
    else err.push(...issuesOf(loaded.error))
  }
  if (err.length > 0) return { exitCode: 1, out: [], err }
  for (const [id, source] of sources) writeArtifact(path.join(root, 'packs', id), source)
  return { exitCode: 0, out: sources.map(([id]) => `wrote packs/${id}/${ARTIFACT}`), err }
}

const invoked = process.argv[1]
if (invoked !== undefined && path.resolve(invoked) === fileURLToPath(import.meta.url)) {
  const result = await generate(fileURLToPath(new URL('../..', import.meta.url)))
  for (const line of result.out) process.stdout.write(`${line}\n`)
  for (const line of result.err) process.stderr.write(`${line}\n`)
  process.exitCode = result.exitCode
}
