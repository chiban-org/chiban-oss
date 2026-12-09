import type { NodePositions, TreePath } from './positions'
import { type Mount, type Provenance, provenanceOf } from './provenance'
import { readYamlText } from './readYaml'

export type AssembleResult =
  | { ok: true; tree: unknown; provenance: Provenance }
  | { ok: false; issues: string[] }

const PACK_FILE = 'pack.yaml'
const GENERATED = 'generated/'
const MOUNT_PATH = /^(?:manifest\.)?[^.]+$/

type ReadFile = { label: string; value: unknown; nodes: NodePositions }
type Folder = { root: string; files: ReadonlyMap<string, ReadFile>; pack: ReadFile }
type MountEntry = { key: string; path: string[]; files: string[]; list: boolean }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOwn(value: unknown, key: string): boolean {
  return isPlainObject(value) && Object.hasOwn(value, key)
}

function readAll(
  root: string,
  texts: ReadonlyMap<string, string>,
): { ok: true; files: Map<string, ReadFile> } | { ok: false; issues: string[] } {
  const files = new Map<string, ReadFile>()
  const issues: string[] = []
  const names = [...texts.keys()].filter((name) => !name.startsWith(GENERATED)).sort()
  for (const name of names) {
    const label = `${root}/${name}`
    const read = readYamlText(label, texts.get(name) ?? '')
    if (read.ok) files.set(name, { label, value: read.value, nodes: read.nodes })
    else issues.push(...read.issues)
  }
  return issues.length > 0 ? { ok: false, issues } : { ok: true, files }
}

function at(folder: Folder, path: TreePath, as: 'key' | 'value'): string {
  const position = (as === 'key' ? folder.pack.nodes.key(path) : null) ??
    folder.pack.nodes.value(path) ?? { line: 1, col: 1 }
  return `${folder.pack.label}:${position.line}:${position.col}`
}

function mountEntries(folder: Folder, issues: string[]): MountEntry[] {
  const files = isPlainObject(folder.pack.value) ? folder.pack.value.files : undefined
  if (files === undefined) return []
  if (!isPlainObject(files)) {
    issues.push(
      `${at(folder, ['files'], 'value')} files: maps each mounted path to a file or a list of files`,
    )
    return []
  }
  const entries: MountEntry[] = []
  for (const [key, value] of Object.entries(files)) {
    const path = key.split('.')
    if (typeof value === 'string') entries.push({ key, path, files: [value], list: false })
    else if (Array.isArray(value) && value.every((v) => typeof v === 'string')) {
      entries.push({ key, path, files: value, list: true })
    } else {
      issues.push(
        `${at(folder, ['files', key], 'value')} files.${key}: names a file or a list of files`,
      )
    }
  }
  return entries
}

function mountIssue(
  folder: Folder,
  entry: MountEntry,
  mounted: ReadonlySet<string>,
): string | null {
  const inline = folder.pack.value
  const [outer] = entry.path
  if (!MOUNT_PATH.test(entry.key)) return 'mount a root key or a manifest key'
  if (entry.path.length > 1 && outer !== undefined && mounted.has(outer)) {
    return `inside files.${outer}, which is a file`
  }
  const parent = entry.path.length > 1 && isPlainObject(inline) ? inline.manifest : inline
  if (entry.path.length > 1 && parent !== undefined && !isPlainObject(parent)) {
    return 'manifest in pack.yaml is not a map'
  }
  if (hasOwn(parent, entry.path.at(-1) ?? '')) return `${entry.key} is also set in pack.yaml`
  return null
}

function fileIssues(folder: Folder, entry: MountEntry, listed: Set<string>): string[] {
  const issues: string[] = []
  entry.files.forEach((name, i) => {
    const where = entry.list ? ['files', entry.key, i] : ['files', entry.key]
    const field = where.slice(1).join('.')
    const file = folder.files.get(name)
    if (listed.has(name))
      issues.push(`${at(folder, where, 'value')} files.${field}: ${name} is listed twice`)
    else if (file === undefined)
      issues.push(`${at(folder, where, 'value')} files.${field}: no file ${name}`)
    else if (entry.list && !Array.isArray(file.value)) {
      const root = file.nodes.value([]) ?? { line: 1, col: 1 }
      issues.push(
        `${file.label}:${root.line}:${root.col} files.${entry.key}: a file listed under a list holds a list`,
      )
    }
    listed.add(name)
  })
  return issues
}

function checkMounts(folder: Folder, entries: readonly MountEntry[]): string[] {
  const issues: string[] = []
  const listed = new Set<string>()
  const mounted = new Set(entries.map((e) => e.key))
  for (const entry of entries) {
    const issue = mountIssue(folder, entry, mounted)
    if (issue !== null)
      issues.push(`${at(folder, ['files', entry.key], 'key')} files.${entry.key}: ${issue}`)
    issues.push(...fileIssues(folder, entry, listed))
  }
  for (const [name, file] of folder.files) {
    if (name !== PACK_FILE && !listed.has(name))
      issues.push(`${file.label}: not listed in ${PACK_FILE} files`)
  }
  return issues
}

function withValue(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): Record<string, unknown> {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  })
  return target
}

function build(folder: Folder, entries: readonly MountEntry[]): { tree: unknown; mounts: Mount[] } {
  const source = isPlainObject(folder.pack.value) ? folder.pack.value : {}
  const tree: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(source))
    if (key !== 'files') withValue(tree, key, value)
  const mounts: Mount[] = [
    { at: [], file: folder.pack.label, nodes: folder.pack.nodes, from: [], rootKey: null },
  ]
  for (const entry of entries) {
    const read = entry.files.map((name) => folder.files.get(name) as ReadFile)
    const value = entry.list ? read.flatMap((f) => f.value as unknown[]) : read[0]?.value
    const [first, second] = entry.path
    if (second === undefined) withValue(tree, entry.key, value)
    else withValue(tree, first ?? '', withValue({ ...(tree.manifest as object) }, second, value))
    mounts.push(...entryMounts(folder, entry, read))
  }
  return { tree, mounts }
}

function entryMounts(folder: Folder, entry: MountEntry, read: readonly ReadFile[]): Mount[] {
  const keyPosition = folder.pack.nodes.key(['files', entry.key])
  const rootKey = keyPosition === null ? null : { file: folder.pack.label, ...keyPosition }
  const [single] = read
  if (!entry.list && single !== undefined) {
    return [{ at: entry.path, file: single.label, nodes: single.nodes, from: [], rootKey }]
  }
  const mounts: Mount[] = [
    {
      at: entry.path,
      file: folder.pack.label,
      nodes: folder.pack.nodes,
      from: ['files', entry.key],
      rootKey,
    },
  ]
  let index = 0
  for (const file of read) {
    const items = file.value as unknown[]
    items.forEach((_, i) => {
      mounts.push({
        at: [...entry.path, index + i],
        file: file.label,
        nodes: file.nodes,
        from: [i],
        rootKey: null,
      })
    })
    index += items.length
  }
  return mounts
}

export function assemblePack(root: string, files: ReadonlyMap<string, string>): AssembleResult {
  if (!files.has(PACK_FILE)) return { ok: false, issues: [`${root}: no ${PACK_FILE}`] }
  const read = readAll(root, files)
  if (!read.ok) return read
  const pack = read.files.get(PACK_FILE) as ReadFile
  const folder: Folder = { root, files: read.files, pack }
  if (!isPlainObject(pack.value)) {
    return { ok: false, issues: [`${at(folder, [], 'value')} ${PACK_FILE}: holds a map`] }
  }
  const issues: string[] = []
  const entries = mountEntries(folder, issues)
  issues.push(...checkMounts(folder, entries))
  if (issues.length > 0) return { ok: false, issues }
  const { tree, mounts } = build(folder, entries)
  return { ok: true, tree, provenance: provenanceOf(mounts) }
}
