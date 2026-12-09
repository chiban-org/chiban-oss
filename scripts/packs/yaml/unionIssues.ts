import type { z } from 'zod'

type Issue = z.core.$ZodIssue
type Path = readonly PropertyKey[]

function valueAt(tree: unknown, path: Path): unknown {
  return path.reduce<unknown>(
    (node, key) =>
      typeof node === 'object' && node !== null
        ? (Object.getOwnPropertyDescriptor(node, key)?.value as unknown)
        : undefined,
    tree,
  )
}

function shapeMiss(issue: Issue, input: unknown): boolean {
  const [key] = issue.path
  if (issue.path.length !== 1 || key === undefined) return false
  if (issue.code === 'invalid_value') return issue.values.length === 1
  const present = typeof input === 'object' && input !== null && Object.hasOwn(input, key)
  return issue.code === 'invalid_type' && !present
}

function matches(branch: readonly Issue[], at: Path, tree: unknown): boolean {
  const input = valueAt(tree, at)
  return branch.every(
    (issue) =>
      !shapeMiss(issue, input) &&
      (issue.code !== 'invalid_union' ||
        issue.path.length > 0 ||
        narrowed({ ...issue, path: [...at] }, tree) !== null),
  )
}

function narrowed(issue: Issue, tree: unknown): Issue[] | null {
  if (issue.code !== 'invalid_union') return null
  const live = issue.errors.filter((branch) => matches(branch, issue.path, tree))
  const [only] = live
  if (live.length !== 1 || only === undefined) return null
  return only.flatMap((inner) =>
    matchedIssues({ ...inner, path: [...issue.path, ...inner.path] }, tree),
  )
}

export function matchedIssues(issue: Issue, tree: unknown): Issue[] {
  return narrowed(issue, tree) ?? [issue]
}
