import { and, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { configVersions } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { Actor } from '@/features/auth/actor'
import { mayUseCounterFor } from '@/features/counter/counterAccess'
import { issuesAtCounter } from '@/features/counter/counterIssue'
import { licenseCheckApplies } from '@/features/licenseChecks/licenseRules'
import type { TownFactValues } from '@/features/lifecycle/choose/lifecycleFor'
import { classificationOpen } from '@/features/localOptions/evaluate'
import { getLocalOptions } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { ProceedingClassification } from '@/features/packs/schema'

export interface DirectIssueType {
  key: string
  label: string
  formKey: string
  requiresLicense: boolean
}

export interface ReviewIntakeType {
  key: string
  label: string
  payTiming: ApplicationTypeBody['payTiming']
}

export interface CounterTypes {
  issueToday: DirectIssueType[]
  takeForReview: ReviewIntakeType[]
}

export function requiresTradeLicense(body: Pick<ApplicationTypeBody, 'classification'>): boolean {
  const trade = packRoles().classifications.tradePermit
  return trade !== null && body.classification === trade
}

export function counterNeedsLicense(
  classification: ProceedingClassification | undefined,
  values: Readonly<Record<string, unknown>>,
): boolean {
  if (classification === undefined) return false
  if (!requiresTradeLicense({ classification: classification.key })) return false
  if (classification.counterHonoursLicenseExemption !== true) return true
  return licenseCheckApplies({ classification: classification.key, values })
}

async function publishedTypes(
  db: DbOrTx,
  signal: AbortSignal,
): Promise<{ key: string; body: ApplicationTypeBody }[]> {
  signal.throwIfAborted()
  const rows = await db
    .select()
    .from(configVersions)
    .where(and(eq(configVersions.kind, 'application_type'), eq(configVersions.status, 'published')))
  return rows
    .map((r) => ({ key: r.key, body: r.body as ApplicationTypeBody }))
    .sort((a, b) => a.body.label.localeCompare(b.body.label))
}

function directIssueType(r: { key: string; body: ApplicationTypeBody }): DirectIssueType {
  return {
    key: r.key,
    label: r.body.label,
    formKey: r.body.formKey,
    requiresLicense: requiresTradeLicense(r.body),
  }
}

async function issuesToday(
  db: DbOrTx,
  actor: Actor | undefined,
  body: ApplicationTypeBody,
  facts: TownFactValues,
  signal: AbortSignal,
): Promise<boolean> {
  if (!issuesAtCounter(body, facts)) return false
  return actor === undefined || (await mayUseCounterFor(db, actor, body.classification, signal))
}

export async function listCounterTypes(
  db: DbOrTx,
  signal: AbortSignal,
  actor?: Actor,
): Promise<CounterTypes> {
  const options = await getLocalOptions(db, signal)
  const decl = loadPack().localOptions
  const types = (await publishedTypes(db, signal)).filter((r) =>
    classificationOpen(r.body.classification, options.values, decl),
  )
  const today = new Set<string>()
  for (const r of types)
    if (await issuesToday(db, actor, r.body, options.facts, signal)) today.add(r.key)
  return {
    issueToday: types.filter((r) => today.has(r.key)).map(directIssueType),
    takeForReview: types
      .filter((r) => !today.has(r.key))
      .map((r) => ({ key: r.key, label: r.body.label, payTiming: r.body.payTiming })),
  }
}
