import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

export interface FileChange {
  readonly path: string
  readonly before: string | null
  readonly after: string | null
}

const PACK_FILE = 'pack.txt'
const PACK_FIELDS_EXPECTED_TO_CHANGE: ReadonlySet<string> = new Set(['version', 'hash'])

function filesUnder(root: string, dir = ''): string[] {
  if (!existsSync(path.join(root, dir))) return []
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = dir === '' ? entry.name : `${dir}/${entry.name}`
    return entry.isDirectory() ? filesUnder(root, rel) : [rel]
  })
}

function textAt(root: string, rel: string): string | null {
  const full = path.join(root, rel)
  return existsSync(full) ? readFileSync(full, 'utf8') : null
}

export function compareTrees(beforeDir: string, afterDir: string): FileChange[] {
  const paths = [...new Set([...filesUnder(beforeDir), ...filesUnder(afterDir)])].sort()
  return paths
    .map((rel) => ({ path: rel, before: textAt(beforeDir, rel), after: textAt(afterDir, rel) }))
    .filter((change) => change.before !== change.after)
}

function fieldsOf(text: string): Map<string, string> {
  return new Map(
    text
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => {
        const [key = '', ...rest] = line.split(' | ')
        return [key, rest.join(' | ')] as const
      }),
  )
}

export function isExpectedChange(change: FileChange): boolean {
  if (change.path !== PACK_FILE || change.before === null || change.after === null) return false
  const before = fieldsOf(change.before)
  const after = fieldsOf(change.after)
  const keys = new Set([...before.keys(), ...after.keys()])
  return [...keys].every(
    (key) => PACK_FIELDS_EXPECTED_TO_CHANGE.has(key) || before.get(key) === after.get(key),
  )
}
