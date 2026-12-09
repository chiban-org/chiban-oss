import { readFileSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(__dirname, '../..')
const IMPORT_STATEMENT = /^import\b[^'"]*['"]([^'"]+)['"]/gm
const TYPE_ONLY = /^import type\b/

export function valueImports(file: string): string[] {
  const source = readFileSync(path.join(ROOT, file), 'utf8')
  return [...source.matchAll(IMPORT_STATEMENT)]
    .filter((match) => !TYPE_ONLY.test(match[0]))
    .map((match) => match[1] ?? '')
}
