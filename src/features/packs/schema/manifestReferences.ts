import { ENGINE_RECIPIENT_ROLES } from '@/features/abutters/roles'
import { UNIQUE_BOARD_FUNCTIONS } from './boardTypes'
import type { PackManifestData } from './manifest'

const engineRecipientRoles: readonly string[] = ENGINE_RECIPIENT_ROLES

function duplicateKeys(label: string, keys: readonly string[]): string[] {
  const seen = new Set<string>()
  const issues: string[] = []
  for (const key of keys) {
    if (seen.has(key)) issues.push(`duplicate ${label} ${key}`)
    seen.add(key)
  }
  return issues
}

function uniqueFunctionIssues(m: PackManifestData): string[] {
  return UNIQUE_BOARD_FUNCTIONS.flatMap((fn) => {
    const [first, ...rest] = m.boardTypes.filter((b) => b.function === fn)
    return first === undefined
      ? []
      : rest.map((b) => `board types ${first.key} and ${b.key} share the unique function ${fn}`)
  })
}

function determinationReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  const regional = m.roles.determinations.regionalImpact
  const role =
    regional !== null && !declared.has(regional)
      ? [`role determinations.regionalImpact names unknown determination ${regional}`]
      : []
  const proximity = m.rules.flatMap((r) =>
    r.kind === 'proximity' && !declared.has(r.determinationKey)
      ? [
          `proximity ${r.key} names determination ${r.determinationKey}, which the pack does not declare`,
        ]
      : [],
  )
  return [...role, ...proximity]
}

function agencyIssues(m: PackManifestData): string[] {
  return m.agencyRecipients
    .filter((a) => engineRecipientRoles.includes(a.key))
    .map((a) => `agency recipient ${a.key} reuses an engine recipient role`)
}

export function contractReferenceIssues(m: PackManifestData): string[] {
  return [
    ...duplicateKeys(
      'determination',
      m.determinations.map((d) => d.key),
    ),
    ...duplicateKeys(
      'agency recipient',
      m.agencyRecipients.map((a) => a.key),
    ),
    ...duplicateKeys(
      'board type',
      m.boardTypes.map((b) => b.key),
    ),
    ...uniqueFunctionIssues(m),
    ...determinationReferenceIssues(m),
    ...agencyIssues(m),
  ]
}
