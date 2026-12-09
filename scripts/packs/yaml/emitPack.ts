import { isDeepStrictEqual } from 'node:util'
import { emitRefusal, emitYaml } from './emitYaml'

export type ListLayout = readonly { file: string; items: readonly unknown[] }[]
export type PackLayout = Readonly<Record<string, string | ListLayout>>

const PACK_FILE = 'pack.yaml'

function entriesOf(value: unknown): [string, unknown][] {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : []
}

function valueAt(source: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((node, key) => new Map(entriesOf(node)).get(key), source)
}

function written(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(written)
  const entries = entriesOf(value)
  if (entries.length === 0) return value
  return Object.fromEntries(
    entries.filter(([, v]) => v !== undefined).map(([k, v]) => [k, written(v)]),
  )
}

function listFiles(
  path: readonly string[],
  value: unknown,
  files: ListLayout,
): (readonly [string, string])[] {
  if (!Array.isArray(value)) throw emitRefusal(path, 'is not a list')
  const items = files.flatMap((f) => f.items)
  if (items.length !== value.length) {
    throw emitRefusal(path, `files hold ${items.length} items, the source holds ${value.length}`)
  }
  items.forEach((item, i) => {
    if (!isDeepStrictEqual(written(item), written(value.at(i))))
      throw emitRefusal(path, `item ${i} differs from the source`)
  })
  return files.map((f) => [f.file, emitYaml(f.items)] as const)
}

function inlineSource(source: unknown, mounted: readonly string[]): Record<string, unknown> {
  const manifestKeys = new Set(
    mounted.filter((p) => p.startsWith('manifest.')).map((p) => p.slice('manifest.'.length)),
  )
  const rootKeys = new Set(mounted.filter((p) => !p.includes('.')))
  const inline = entriesOf(source)
    .filter(([key]) => !rootKeys.has(key))
    .map(([key, value]): [string, unknown] =>
      key === 'manifest' && manifestKeys.size > 0
        ? [key, Object.fromEntries(entriesOf(value).filter(([k]) => !manifestKeys.has(k)))]
        : [key, value],
    )
  return Object.fromEntries(inline)
}

export function emitPackFiles(source: unknown, layout: PackLayout): ReadonlyMap<string, string> {
  const written = new Map<string, string>()
  const filesMap: [string, string | string[]][] = []
  for (const [path, target] of Object.entries(layout)) {
    const segments = path.split('.')
    const value = valueAt(source, segments)
    if (value === undefined) throw emitRefusal(segments, 'is not in the source')
    const texts =
      typeof target === 'string'
        ? [[target, emitYaml(value)] as const]
        : listFiles(segments, value, target)
    for (const [file, text] of texts) {
      if (written.has(file) || file === PACK_FILE)
        throw emitRefusal(segments, `writes ${file} twice`)
      written.set(file, text)
    }
    filesMap.push([path, typeof target === 'string' ? target : target.map((f) => f.file)])
  }
  const inline = inlineSource(source, Object.keys(layout))
  const pack = filesMap.length > 0 ? { ...inline, files: Object.fromEntries(filesMap) } : inline
  return new Map([[PACK_FILE, emitYaml(pack)], ...written])
}
