import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { noticeItems, noticeSets } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { type DeterminationFlags, recordedFlags } from '@/features/determinations/flags'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { requirementsFor } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import type { NoticeRequirementRule, ProceedingClassification } from '@/features/packs/schema'

export function rolesMissingFromList(
  classification: ProceedingClassification,
  rules: readonly NoticeRequirementRule[],
  flags: DeterminationFlags,
  listed: readonly { roles: readonly string[] }[],
  countOnlyWhenRules = false,
): string[] {
  const required = new Set(
    (classification.abutters?.conditionalRoles ?? [])
      .filter((c) => flags[c.when] === true)
      .map((c) => c.role),
  )
  const named = rules.flatMap((rule) =>
    (rule.onlyWhen === undefined || (countOnlyWhenRules && flags[rule.onlyWhen] === true)) &&
    'roles' in rule.recipients
      ? rule.recipients.roles.filter((role) => required.has(role))
      : [],
  )
  const present = new Set(listed.flatMap((r) => r.roles))
  return [...new Set(named)].filter((role) => !present.has(role)).sort()
}

export function rolesMissingAtCertification(
  classification: ProceedingClassification,
  rules: readonly NoticeRequirementRule[],
  flags: DeterminationFlags,
  listed: readonly { roles: readonly string[] }[],
): string[] {
  return rolesMissingFromList(
    classification,
    rules,
    flags,
    listed,
    classification.certifyConditionalRecipients === true,
  )
}

async function rootSetOf(db: DbOrTx, setId: string): Promise<string> {
  const [row] = await db
    .select({ inheritedFrom: noticeSets.inheritedFrom })
    .from(noticeSets)
    .where(eq(noticeSets.id, setId))
  return row?.inheritedFrom == null ? setId : await rootSetOf(db, row.inheritedFrom)
}

export async function rolesMissingFromNotices(
  db: DbOrTx,
  input: { applicationId: string; setId: string; stage: NoticeRequirementRule['stage'] },
  signal: AbortSignal,
): Promise<string[]> {
  const app = await loadApplicationContext(db, input.applicationId, signal)
  const classification = loadPack().classifications.find(
    (c) => c.key === app?.typeBody.classification,
  )
  if (app === null || classification === undefined) return []
  const flags = await recordedFlags(db, input.applicationId)
  const rules = requirementsFor(classification, flags, input.stage, optionSnapshotOf(app))
  const items = await db
    .select({ roles: noticeItems.roles })
    .from(noticeItems)
    .where(eq(noticeItems.setId, await rootSetOf(db, input.setId)))
  return rolesMissingAtCertification(classification, rules, flags, items)
}
