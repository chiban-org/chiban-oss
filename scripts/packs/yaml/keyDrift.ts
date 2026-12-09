export type DriftPath = (string | number)[]
export type KeyDrift = { dropped: DriftPath[]; added: DriftPath[] }
export type PathIssue = { path: DriftPath; message: string }

export const UNKNOWN_KEY = 'unknown key'
export const DEFAULTED_KEY = 'missing; the contract defaults it, so the pack writes it'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function walk(input: unknown, output: unknown, path: DriftPath, drift: KeyDrift): void {
  if (Array.isArray(input) && Array.isArray(output) && input.length === output.length) {
    input.forEach((item: unknown, i) => {
      walk(item, output.at(i), [...path, i], drift)
    })
    return
  }
  if (!isPlainObject(input) || !isPlainObject(output)) return
  const outputs = new Map(Object.entries(output))
  for (const [key, value] of Object.entries(input)) {
    if (outputs.has(key)) walk(value, outputs.get(key), [...path, key], drift)
    else drift.dropped.push([...path, key])
  }
  for (const key of outputs.keys()) {
    if (!Object.hasOwn(input, key)) drift.added.push([...path, key])
  }
}

export function keyDrift(input: unknown, output: unknown): KeyDrift {
  const drift: KeyDrift = { dropped: [], added: [] }
  walk(input, output, [], drift)
  return drift
}

export function driftIssues(drift: KeyDrift): PathIssue[] {
  return [
    ...drift.dropped.map((path) => ({ path, message: UNKNOWN_KEY })),
    ...drift.added.map((path) => ({ path, message: DEFAULTED_KEY })),
  ]
}
