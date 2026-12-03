import { ENGINE_RECIPIENT_ROLES } from '@/features/abutters/roles'
import { NON_DECIDING_BOARD_FUNCTIONS, UNIQUE_BOARD_FUNCTIONS } from './boardTypes'
import { clockFactConditions } from './clockFacts'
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
  const classifications = m.classifications.flatMap((c) =>
    (c.determinationKeys ?? [])
      .filter((key) => !declared.has(key))
      .map(
        (key) =>
          `classification ${c.key} names determination ${key}, which the pack does not declare`,
      ),
  )
  const exemptions = m.classifications.flatMap((c) =>
    c.restrictionExemptDetermination !== undefined &&
    !declared.has(c.restrictionExemptDetermination)
      ? [
          `classification ${c.key} names restriction exemption determination ${c.restrictionExemptDetermination}, which the pack does not declare`,
        ]
      : [],
  )
  return [...role, ...proximity, ...classifications, ...exemptions]
}

const REGIONAL_IMPACT_WORKFLOW_ANSWERS = [
  { key: 'yes', satisfies: true, requires: null },
  { key: 'no', satisfies: false, requires: null },
  { key: 'previously_determined', satisfies: false, requires: 'reference' },
] as const

export function regionalImpactWorkflowIssues(m: PackManifestData): string[] {
  const key = m.roles.determinations.regionalImpact
  const determination = m.determinations.find((d) => d.key === key)
  if (determination === undefined) return []
  const matches =
    determination.answers.length === REGIONAL_IMPACT_WORKFLOW_ANSWERS.length &&
    REGIONAL_IMPACT_WORKFLOW_ANSWERS.every((wanted) =>
      determination.answers.some(
        (a) =>
          a.key === wanted.key &&
          a.satisfies === wanted.satisfies &&
          a.requires === wanted.requires,
      ),
    )
  return matches
    ? []
    : [
        `the regional impact workflow needs answers yes, no and previously_determined on ${determination.key}`,
      ]
}

const REGIONAL_RULE_ROLES = [
  'regionalImpactGate',
  'regionalImpactComment',
  'regionalImpactDetermination',
  'regionalImpactTransmittal',
] as const

export function regionalImpactRoleIssues(m: PackManifestData): string[] {
  if (m.roles.determinations.regionalImpact === null) {
    return REGIONAL_RULE_ROLES.flatMap((role) =>
      m.roles.rules[role] === null
        ? []
        : [`role rules.${role} needs determinations.regionalImpact`],
    )
  }
  return m.roles.rules.regionalImpactDetermination === null
    ? ['role determinations.regionalImpact needs rules.regionalImpactDetermination']
    : []
}

export function conditionReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  const notices = m.rules.flatMap((r) =>
    r.kind === 'notice_requirement' && r.onlyWhen !== undefined && !declared.has(r.onlyWhen)
      ? [`notice_requirement ${r.key} onlyWhen ${r.onlyWhen} is not a declared determination`]
      : [],
  )
  const roles = m.classifications.flatMap((c) =>
    (c.abutters?.conditionalRoles ?? []).flatMap((conditional) =>
      declared.has(conditional.when)
        ? []
        : [
            `classification ${c.key} conditional role ${conditional.role} waits on ${conditional.when}, which is not a declared determination`,
          ],
    ),
  )
  return [...notices, ...roles]
}

export function determinationFactIssues(m: PackManifestData): string[] {
  const declared = new Set(m.determinations.map((d) => d.key))
  return m.rules.flatMap((r) =>
    r.kind !== 'clock'
      ? []
      : clockFactConditions(r).flatMap((c) =>
          c.fact === 'determination' && !declared.has(c.key)
            ? [`clock ${r.key} names determination ${c.key}, which the pack does not declare`]
            : [],
        ),
  )
}

function agencyIssues(m: PackManifestData): string[] {
  return m.agencyRecipients
    .filter((a) => engineRecipientRoles.includes(a.key))
    .map((a) => `agency recipient ${a.key} reuses an engine recipient role`)
}

export function recipientReferenceIssues(m: PackManifestData): string[] {
  const agencies = new Set(m.agencyRecipients.map((a) => a.key))
  const known = (role: string) => engineRecipientRoles.includes(role) || agencies.has(role)
  const classifications = m.classifications.flatMap((c) =>
    [...(c.abutters?.roles ?? []), ...(c.abutters?.conditionalRoles.map((x) => x.role) ?? [])]
      .filter((role) => !known(role))
      .map(
        (role) =>
          `classification ${c.key} names recipient role ${role}, which is neither an engine role nor a declared agency`,
      ),
  )
  const notices = m.rules.flatMap((r) =>
    r.kind === 'notice_requirement' && 'roles' in r.recipients
      ? r.recipients.roles
          .filter((role) => !known(role))
          .map(
            (role) =>
              `notice_requirement ${r.key} names recipient role ${role}, which is neither an engine role nor a declared agency`,
          )
      : [],
  )
  const proximity = m.rules.flatMap((r) =>
    r.kind === 'proximity' && !agencies.has(r.recipientRole)
      ? [`proximity ${r.key} recipient ${r.recipientRole} is not a declared agency`]
      : [],
  )
  return [...classifications, ...notices, ...proximity]
}

interface BoardNaming {
  field: string
  kinds: readonly string[]
}

function boardNamings(node: unknown): BoardNaming[] {
  if (Array.isArray(node)) return node.flatMap(boardNamings)
  if (typeof node !== 'object' || node === null) return []
  const record = node as Record<string, unknown>
  const own: BoardNaming[] = []
  if (record.fact === 'finalReviewBoard' && Array.isArray(record.in)) {
    own.push({ field: 'finalReviewBoard', kinds: record.in as string[] })
  }
  if (Array.isArray(record.boardTypes)) {
    own.push({ field: 'boardTypes', kinds: record.boardTypes as string[] })
  }
  const earlier = record.earlierOfNextRegularMeeting
  if (typeof earlier === 'object' && earlier !== null) {
    const kind = (earlier as { boardKind?: unknown }).boardKind
    if (typeof kind === 'string') {
      own.push({ field: 'earlierOfNextRegularMeeting.boardKind', kinds: [kind] })
    }
  }
  return [...own, ...Object.values(record).flatMap(boardNamings)]
}

function boardReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.boardTypes.map((b) => b.key))
  const nonDeciding = new Set(
    m.boardTypes
      .filter((b) => (NON_DECIDING_BOARD_FUNCTIONS as readonly string[]).includes(b.function))
      .map((b) => b.key),
  )
  const classifications = m.classifications.flatMap((c) => {
    if (c.boardKind === null) return []
    if (!declared.has(c.boardKind)) {
      return [`classification ${c.key} boardKind ${c.boardKind} is not a declared board type`]
    }
    return nonDeciding.has(c.boardKind)
      ? [`classification ${c.key} names board ${c.boardKind}, which does not decide applications`]
      : []
  })
  const rules = m.rules.flatMap((r) =>
    boardNamings(r).flatMap((n) =>
      n.kinds
        .filter((kind) => !declared.has(kind))
        .map((kind) => `rule ${r.key} ${n.field} ${kind} is not a declared board type`),
    ),
  )
  return [...classifications, ...rules, ...legislativeReferenceIssues(m)]
}

function functionOfDeclared(m: PackManifestData, kind: string | null | undefined): string | null {
  return m.boardTypes.find((b) => b.key === kind)?.function ?? null
}

function legislativeReferenceIssues(m: PackManifestData): string[] {
  return m.classifications.flatMap((c) => {
    const prefix = `classification ${c.key}:`
    const issues: string[] = []
    const legislative = c.legislativeBoardKind
    if (legislative !== undefined && functionOfDeclared(m, legislative) !== 'legislative') {
      issues.push(`${prefix} legislativeBoardKind ${legislative} is not a legislative board type`)
    }
    if (c.boardKind !== null && functionOfDeclared(m, c.boardKind) === 'legislative') {
      issues.push(`${prefix} boardKind ${c.boardKind} is a legislative board type`)
    }
    if (c.acceptance === 'staff' && functionOfDeclared(m, c.boardKind) !== 'planning') {
      issues.push(`${prefix} acceptance staff needs a planning board`)
    }
    return issues
  })
}

function codeEditionReferenceIssues(m: PackManifestData): string[] {
  const declared = new Set(m.classifications.map((c) => c.key))
  return m.codeEditions.flatMap((e) =>
    (e.classifications ?? [])
      .filter((key) => !declared.has(key))
      .map(
        (key) =>
          `code edition ${e.key} names classification ${key}, which the pack does not declare`,
      ),
  )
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
    ...regionalImpactWorkflowIssues(m),
    ...regionalImpactRoleIssues(m),
    ...conditionReferenceIssues(m),
    ...determinationFactIssues(m),
    ...agencyIssues(m),
    ...recipientReferenceIssues(m),
    ...boardReferenceIssues(m),
    ...codeEditionReferenceIssues(m),
  ]
}
