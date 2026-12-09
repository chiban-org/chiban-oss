import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

const SOURCE_FILE = /\.tsx?$/
const TEST_FILE = /\.test\.tsx?$/
const FIXTURE_FILE = /\.fixtures\.ts$/
const YAML_FILE = /\.yaml$/

async function walk(
  dir: string,
  found: string[],
  wanted: (name: string) => boolean,
): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) await walk(full, found, wanted)
    else if (wanted(entry.name)) found.push(full)
  }
}

const isSourceFile = (name: string) => SOURCE_FILE.test(name) && !TEST_FILE.test(name)
const isTestFile = (name: string) => TEST_FILE.test(name)
const isYamlFile = (name: string) => YAML_FILE.test(name)
const isModuleFile = (name: string) => isSourceFile(name) && !FIXTURE_FILE.test(name)

async function matching(
  roots: string[],
  pattern: RegExp,
  wanted: (name: string) => boolean,
): Promise<string[]> {
  const files: string[] = []
  for (const root of roots) await walk(root, files, wanted)
  const hits: string[] = []
  for (const file of files) {
    if (pattern.test(await readFile(file, 'utf8'))) hits.push(file)
  }
  return hits.sort()
}

export function filesMatching(roots: string[], pattern: RegExp): Promise<string[]> {
  return matching(roots, pattern, isSourceFile)
}

export function testFilesMatching(roots: string[], pattern: RegExp): Promise<string[]> {
  return matching(roots, pattern, isTestFile)
}

export function yamlFilesMatching(roots: string[], pattern: RegExp): Promise<string[]> {
  return matching(roots, pattern, isYamlFile)
}

export async function typeScriptModules(dir: string): Promise<string[]> {
  const found: string[] = []
  await walk(dir, found, isModuleFile)
  return found.map((file) => path.relative(dir, file).split(path.sep).join('/')).sort()
}

const STATUS_IDENTIFIER = '\\b(?:status|state|stateKey|STATUSES\\w*)\\b'

export function statusAccess(keys: readonly string[]): RegExp {
  if (keys.length === 0) return /(?!)/
  const alternatives = keys.map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
  const quoted = `['"\`](?:${alternatives})['"\`]`
  return new RegExp(`${STATUS_IDENTIFIER}.{0,40}${quoted}|${quoted}.{0,40}${STATUS_IDENTIFIER}`)
}
