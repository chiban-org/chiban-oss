import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { clocks, type FollowUpKind, followUpFilings, followUpReleases } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { hasCapability } from '@/features/authz/capabilities'
import { requireDue } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { consentDocumentChoices, type DocumentChoice } from '@/features/clocks/consentDocuments'
import { followUpRuleKeys } from '@/features/clocks/followUpKeys'
import { restrictionConditions } from '@/features/followUps/conditions'
import { kindOfRuleKey, unreleasedCertificateId } from '@/features/followUps/followUpRows'
import { type RestrictionRefundDue, restrictionFeeRefundDue } from '@/features/followUps/refundDue'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'

export type { RestrictionRefundDue }

export interface FollowUpFilingView {
  filedOn: CivilDate
  reference: string
  release: { filedOn: CivilDate; reference: string } | null
  released: { filedOn: CivilDate; reference: string } | null
}

export interface FollowUpItem {
  clockId: string
  kind: FollowUpKind
  label: string
  citation: { label: string; url: string | null }
  dueOn: CivilDate
  status: string
  filing: FollowUpFilingView | null
}

export interface FollowUpsPanelData {
  applicationId: string
  items: FollowUpItem[]
  releaseExpected: boolean
  mayAmend: boolean
  mayRelease: boolean
  conditions: string[]
  refund: RestrictionRefundDue | null
  canRecord: boolean
  canRefund: boolean
  documents: DocumentChoice[]
  today: CivilDate
}

const KIND_ORDER: readonly FollowUpKind[] = ['restriction_certificate', 'map_update']
const OPEN: readonly string[] = ['running', 'overdue']

function filingView(
  row: typeof followUpFilings.$inferSelect | undefined,
  releases: (typeof followUpReleases.$inferSelect)[],
): FollowUpFilingView | null {
  if (row === undefined) return null
  const release =
    row.releaseFiledOn === null || row.releaseReference === null
      ? null
      : { filedOn: row.releaseFiledOn as CivilDate, reference: row.releaseReference }
  const outright = releases.find((r) => r.releasesFilingId === row.id)
  const released =
    outright === undefined
      ? null
      : { filedOn: outright.releasedOn as CivilDate, reference: outright.reference }
  return { filedOn: row.filedOn as CivilDate, reference: row.reference, release, released }
}

async function followUpItems(db: Db, applicationId: string, keys: string[]) {
  const rows = await db
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        inArray(clocks.ruleKey, keys),
        ne(clocks.status, 'superseded'),
      ),
    )
    .orderBy(asc(clocks.createdAt), asc(clocks.id))
  const filings = await db
    .select()
    .from(followUpFilings)
    .where(eq(followUpFilings.applicationId, applicationId))
  const releases = await db
    .select()
    .from(followUpReleases)
    .where(eq(followUpReleases.applicationId, applicationId))
  const pack = loadPack()
  const items = rows.map((c): FollowUpItem => {
    const rule = ruleByKey(pack, c.ruleKey, c.ruleVersion)
    return {
      clockId: c.id,
      kind: kindOfRuleKey(c.ruleKey),
      label: rule.label,
      citation: rule.citation,
      dueOn: requireDue(c),
      status: c.status,
      filing: filingView(
        filings.find((f) => f.clockId === c.id),
        releases,
      ),
    }
  })
  return items.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
}

export async function loadFollowUpsPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<FollowUpsPanelData | null> {
  signal.throwIfAborted()
  const keys = followUpRuleKeys()
  if (keys.length === 0 && activePack().restrictionFee === null) return null
  const items = keys.length === 0 ? [] : await followUpItems(db, applicationId, keys)
  const refund = await restrictionFeeRefundDue(db, applicationId, signal)
  if (items.length === 0 && refund === null) return null
  const certificates = items.filter((i) => i.kind === 'restriction_certificate')
  const certificateOpen = certificates.some((i) => OPEN.includes(i.status))
  const unreleased = (await unreleasedCertificateId(db, applicationId)) !== null
  return {
    applicationId,
    items,
    releaseExpected: certificateOpen && unreleased,
    mayAmend: !certificateOpen && unreleased,
    mayRelease: !certificateOpen && unreleased,
    conditions: await restrictionConditions(db, applicationId, signal),
    refund,
    canRecord: await hasCapability(db, actor.userId, 'application.manage', signal),
    canRefund: await hasCapability(db, actor.userId, 'payment.refund_void_correct', signal),
    documents: await consentDocumentChoices(db, applicationId),
    today: await townToday(db, new Date(), signal),
  }
}
