import { AppealRouteSchema, appealRouteIssuesByRoute } from './appealRoutes'
import type { CountingPolicy } from './counting'
import { countingProfileIssuesByRule } from './countingProfiles'
import type { PackManifestData } from './manifest'

export interface PartIssue {
  path: (string | number)[]
  message: string
}

export interface LoadParts {
  appealRoutes: readonly unknown[]
  countingProfiles?: Readonly<Record<string, CountingPolicy>>
}

export interface CrossCheckedParts extends LoadParts {
  portal: { commonJobs: readonly { key: string }[] }
  starters: readonly { applicationType: { prefix: string } }[]
}

export function loadPartIssues(manifest: PackManifestData, parts: LoadParts): PartIssue[] {
  const routes = appealRouteIssuesByRoute(parts.appealRoutes, manifest).flatMap((messages, i) =>
    messages.map((message) => ({ path: ['appealRoutes', i], message })),
  )
  const profiles = countingProfileIssuesByRule({ manifest, ...parts }).map(({ rule, message }) => ({
    path: ['manifest', 'rules', rule],
    message,
  }))
  return [...routes, ...profiles]
}

function parsedRoutes(routes: readonly unknown[]) {
  return routes.flatMap((raw, index) => {
    const parsed = AppealRouteSchema.safeParse(raw)
    return parsed.success ? [{ index, route: parsed.data }] : []
  })
}

function finalReviewBoardIssues(manifest: PackManifestData, routes: readonly unknown[]) {
  const declared = new Set(manifest.boardTypes.map((t) => t.key))
  return parsedRoutes(routes).flatMap(({ index, route }) => {
    const board = route.when?.finalReviewBoard
    return board === undefined || declared.has(board)
      ? []
      : [
          {
            path: ['appealRoutes', index],
            message: `appealRoute ${route.key}: when.finalReviewBoard ${board} is not a declared board type`,
          },
        ]
  })
}

function exclusionIssues(manifest: PackManifestData, routes: readonly unknown[]) {
  const declared = new Set(manifest.classifications.map((c) => c.key))
  return parsedRoutes(routes).flatMap(({ index, route }) =>
    (route.excludedClassifications ?? [])
      .filter((key) => !declared.has(key))
      .map((key) => ({
        path: ['appealRoutes', index],
        message: `appealRoute ${route.key}: excludedClassifications names ${key}, which the pack does not declare`,
      })),
  )
}

function commonJobIssues(parts: CrossCheckedParts): PartIssue[] {
  const prefixes = new Set(parts.starters.map((s) => s.applicationType.prefix))
  return parts.portal.commonJobs.flatMap((job, i) =>
    prefixes.has(job.key)
      ? []
      : [
          {
            path: ['portal', 'commonJobs', i],
            message: `portal common job ${job.key} names no starter prefix`,
          },
        ],
  )
}

export function packPartIssues(manifest: PackManifestData, parts: CrossCheckedParts): PartIssue[] {
  return [
    ...loadPartIssues(manifest, parts),
    ...finalReviewBoardIssues(manifest, parts.appealRoutes),
    ...exclusionIssues(manifest, parts.appealRoutes),
    ...commonJobIssues(parts),
  ]
}
