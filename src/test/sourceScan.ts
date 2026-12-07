import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const SOURCE_FILE = /\.tsx?$/
const TEST_FILE = /\.test\.tsx?$/

async function walk(dir: string, found: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, found)
    else if (SOURCE_FILE.test(entry.name) && !TEST_FILE.test(entry.name)) found.push(full)
  }
}

export async function filesMatching(roots: string[], pattern: RegExp): Promise<string[]> {
  const files: string[] = []
  for (const root of roots) await walk(root, files)
  const hits: string[] = []
  for (const file of files) {
    if (pattern.test(await readFile(file, 'utf8'))) hits.push(file)
  }
  return hits.sort()
}

const STATUS_IDENTIFIER = '\\b(?:status|state|stateKey|STATUSES\\w*)\\b'

export function statusAccess(keys: readonly string[]): RegExp {
  if (keys.length === 0) return /(?!)/
  const alternatives = keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const quoted = `['"\`](?:${alternatives})['"\`]`
  return new RegExp(`${STATUS_IDENTIFIER}.{0,40}${quoted}|${quoted}.{0,40}${STATUS_IDENTIFIER}`)
}
