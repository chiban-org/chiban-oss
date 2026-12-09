import {
  isMap,
  isScalar,
  isSeq,
  LineCounter,
  type Pair,
  Parser,
  parseAllDocuments,
  type Scalar,
  type YAMLError,
  type YAMLMap,
  type YAMLWarning,
} from 'yaml'
import {
  type NodePositions,
  type Position,
  type PositionTable,
  positionTable,
  type TreePath,
} from './positions'

export type ReadYamlResult =
  | { ok: true; value: unknown; nodes: NodePositions }
  | { ok: false; issues: string[] }

type Refusal = { offset: number; reason: string }

type Walk = { table: PositionTable; refusals: Refusal[]; position: (offset: number) => Position }

const ANCHORS = 'anchors and aliases are not allowed'
const TOKEN_REASONS: ReadonlyMap<unknown, string> = new Map([
  ['comment', 'comments are not allowed; put the reason in a label or citation'],
  ['anchor', ANCHORS],
  ['alias', ANCHORS],
  ['tag', 'tags are not allowed'],
])

function tokenRefusals(text: string): Refusal[] {
  const out: Refusal[] = []
  const visit = (token: unknown): void => {
    if (token === null || typeof token !== 'object') return
    if (Array.isArray(token)) {
      for (const child of token) visit(child)
      return
    }
    const { type, offset } = token as { type?: unknown; offset?: unknown }
    const reason = TOKEN_REASONS.get(type)
    if (reason !== undefined && typeof offset === 'number') out.push({ offset, reason })
    for (const child of Object.values(token)) visit(child)
  }
  let documents = 0
  for (const token of new Parser().parse(text)) {
    if (token.type === 'document') {
      documents += 1
      if (documents > 1) out.push({ offset: token.offset, reason: 'a file holds one document' })
    }
    visit(token)
  }
  return out
}

function offsetOf(node: unknown): number | null {
  if (node === null || typeof node !== 'object' || !('range' in node)) return null
  const range = (node as { range?: unknown }).range
  return Array.isArray(range) && typeof range[0] === 'number' ? range[0] : null
}

function describeKey(key: unknown): string {
  if (isScalar(key)) return String(key.value)
  if (key === null || key === undefined) return 'null'
  return JSON.stringify((key as { toJSON(): unknown }).toJSON())
}

function keyRefusal(pair: Pair, seen: ReadonlySet<string>): string | null {
  const key = pair.key
  if (!isScalar(key) || typeof key.value !== 'string') {
    return `key ${describeKey(key)} is not a string; quote it`
  }
  if (key.type === 'PLAIN' && key.value === '<<') return 'merge keys are not allowed'
  if (seen.has(key.value)) return `duplicate key ${key.value}`
  return null
}

function mapValue(map: YAMLMap, path: TreePath, walk: Walk): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  const seen = new Set<string>()
  for (const pair of map.items) {
    const keyOffset = offsetOf(pair.key) ?? offsetOf(pair.value) ?? offsetOf(map) ?? 0
    const refusal = keyRefusal(pair, seen)
    if (refusal !== null) {
      walk.refusals.push({ offset: keyOffset, reason: refusal })
      continue
    }
    const key = String((pair.key as { value: string }).value)
    seen.add(key)
    const childPath = [...path, key]
    walk.table.record(childPath, 'key', walk.position(keyOffset))
    Object.defineProperty(out, key, {
      value: located(pair.value, childPath, walk, keyOffset),
      enumerable: true,
      writable: true,
      configurable: true,
    })
  }
  return out
}

function numberRefusal(scalar: Scalar, at: number): Refusal | null {
  const value = scalar.value
  if (typeof value !== 'number') return null
  const written = scalar.source ?? String(value)
  if (!Number.isFinite(value)) {
    return {
      offset: at,
      reason: `${written} cannot be kept in the artifact; write a finite number`,
    }
  }
  return Object.is(value, -0)
    ? { offset: at, reason: `${written} cannot be kept in the artifact; write 0` }
    : null
}

function scalarValue(scalar: Scalar, walk: Walk, fallback: number): unknown {
  const refusal = numberRefusal(scalar, offsetOf(scalar) ?? fallback)
  if (refusal !== null) walk.refusals.push(refusal)
  return scalar.value
}

function located(node: unknown, path: TreePath, walk: Walk, fallback: number): unknown {
  walk.table.record(path, 'value', walk.position(offsetOf(node) ?? fallback))
  if (isMap(node)) return mapValue(node, path, walk)
  if (isSeq(node)) {
    const start = offsetOf(node) ?? fallback
    return node.items.map((item, i) => located(item, [...path, i], walk, start))
  }
  if (isScalar(node)) return scalarValue(node, walk, fallback)
  return null
}

function errorRefusals(errors: readonly (YAMLError | YAMLWarning)[]): Refusal[] {
  return errors.map((e) => ({ offset: e.pos[0], reason: e.message.split('\n')[0] ?? e.message }))
}

export function readYamlText(file: string, text: string): ReadYamlResult {
  const lineCounter = new LineCounter()
  const documents = parseAllDocuments(text, {
    lineCounter,
    schema: 'core',
    merge: false,
    uniqueKeys: false,
    prettyErrors: false,
  })
  const position = (offset: number): Position => lineCounter.linePos(offset)
  const walk: Walk = { table: positionTable(), refusals: tokenRefusals(text), position }
  const streamErrors = 'empty' in documents ? documents.errors : []
  walk.refusals.push(...errorRefusals(streamErrors))
  for (const doc of documents) {
    walk.refusals.push(...errorRefusals(doc.errors), ...errorRefusals(doc.warnings))
  }
  const value = located(documents[0]?.contents ?? null, [], walk, 0)
  if (walk.refusals.length > 0) {
    const issues = [...walk.refusals]
      .sort((a, b) => a.offset - b.offset)
      .map((r) => {
        const at = position(r.offset)
        return `${file}:${at.line}:${at.col} YAML: ${r.reason}`
      })
    return { ok: false, issues }
  }
  return { ok: true, value, nodes: walk.table.nodes }
}
