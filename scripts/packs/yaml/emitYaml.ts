import { Document, isMap, isScalar, isSeq, type YAMLMap, type YAMLSeq } from 'yaml'
import { AppError, ErrorIds } from '@/constants/errorIds'

const MAX_COLUMNS = 100
const DOCUMENT_OPTIONS = { schema: 'core', aliasDuplicateObjects: false } as const
const TEXT_OPTIONS = { lineWidth: 0, flowCollectionPadding: false, blockQuote: 'literal' } as const

type EmitPath = readonly (string | number)[]

const BUILT_INS: readonly (readonly [abstract new (...args: never[]) => unknown, string])[] = [
  [Date, 'Date'],
  [Map, 'Map'],
  [Set, 'Set'],
]

export function emitRefusal(path: EmitPath, what: string): AppError {
  const where = path.length === 0 ? 'the root' : path.join('.')
  return new AppError(ErrorIds.PACK_INVALID, `emit: ${where} ${what}`)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function numberKind(value: number): string | null {
  if (Number.isNaN(value)) return 'NaN'
  if (!Number.isFinite(value)) return 'an infinity'
  return Object.is(value, -0) ? '-0' : null
}

function kindOf(value: unknown): string | null {
  if (value === undefined) return 'undefined'
  if (typeof value === 'function') return 'a function'
  if (typeof value === 'bigint') return 'a bigint'
  if (typeof value === 'symbol') return 'a symbol'
  if (typeof value === 'number') return numberKind(value)
  if (typeof value !== 'object' || value === null || Array.isArray(value) || isPlainObject(value))
    return null
  const builtIn = BUILT_INS.find(([type]) => value instanceof type)
  return `a ${builtIn?.[1] ?? value.constructor.name}`
}

function check(value: unknown, path: EmitPath): void {
  const kind = kindOf(value)
  if (kind !== null) throw emitRefusal(path, `holds ${kind}`)
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) check(value.at(i), [...path, i])
    return
  }
  if (!isPlainObject(value)) return
  for (const [key, child] of Object.entries(value)) {
    if (child !== undefined) check(child, [...path, key])
  }
}

function text(value: unknown, flow: boolean): string {
  const doc = new Document(value, DOCUMENT_OPTIONS)
  if (flow && isSeq(doc.contents)) doc.contents.flow = true
  return doc.toString(TEXT_OPTIONS).trimEnd()
}

function flowable(seq: YAMLSeq): boolean {
  return (
    seq.items.length > 0 &&
    seq.items.every(
      (item) => isScalar(item) && !(typeof item.value === 'string' && item.value.includes('\n')),
    )
  )
}

function layoutValue(node: unknown, inlineColumn: number, nestedColumn: number): void {
  if (isMap(node)) {
    layoutMap(node, nestedColumn)
    return
  }
  if (!isSeq(node)) return
  if (flowable(node) && inlineColumn + text(node.toJSON(), true).length <= MAX_COLUMNS) {
    node.flow = true
    return
  }
  for (const item of node.items) layoutValue(item, nestedColumn + 2, nestedColumn + 2)
}

function layoutMap(map: YAMLMap, column: number): void {
  for (const pair of map.items) {
    const key = isScalar(pair.key) ? text(pair.key.value, false) : ''
    layoutValue(pair.value, column + key.length + 2, column + 2)
  }
}

export function emitYaml(value: unknown): string {
  check(value, [])
  const doc = new Document(value, DOCUMENT_OPTIONS)
  layoutValue(doc.contents, 0, 0)
  return doc.toString(TEXT_OPTIONS)
}
