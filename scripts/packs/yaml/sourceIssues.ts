import { AppError, ErrorIds } from '@/constants/errorIds'
import { UNKNOWN_KEY } from './keyDrift'
import type { TreePath } from './positions'
import type { Located, Provenance } from './provenance'
import { locateSubject } from './subjects'

export type SourceIssue = { path: TreePath; message: string }

function at(located: Located): string {
  return `${located.file}:${located.line}:${located.col}`
}

function formatIssue(
  root: string,
  provenance: Provenance,
  tree: unknown,
  issue: SourceIssue,
): string {
  if (issue.path.length > 0) {
    const field = issue.path.join('.')
    const located = provenance.locate(issue.path, issue.message === UNKNOWN_KEY ? 'key' : 'value')
    return `${located === null ? `${root}:` : at(located)} ${field}: ${issue.message}`
  }
  const subject = locateSubject(issue.message, tree)
  const located = subject === null ? null : provenance.locate(subject, 'value')
  return `${located === null ? `${root}:` : at(located)} ${issue.message}`
}

export function formatIssues(
  root: string,
  provenance: Provenance,
  tree: unknown,
  issues: readonly SourceIssue[],
): string[] {
  return issues.map((issue) => formatIssue(root, provenance, tree, issue))
}

export function packInvalid(issues: string[]): AppError {
  return new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', { issues })
}
