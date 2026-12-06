import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { clocks, type FollowUpKind, followUpFilings, followUpReleases } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { certificateRuleKey, mapUpdateRuleKey } from '@/features/clocks/followUpKeys'

export function ruleKeyOfKind(kind: FollowUpKind): string | null {
  return kind === 'restriction_certificate' ? certificateRuleKey() : mapUpdateRuleKey()
}

export function kindOfRuleKey(ruleKey: string): FollowUpKind {
  return ruleKey === certificateRuleKey() ? 'restriction_certificate' : 'map_update'
}

export async function openFollowUpClock(tx: Tx, applicationId: string, ruleKey: string) {
  const [open] = await tx
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        eq(clocks.ruleKey, ruleKey),
        inArray(clocks.status, ['running', 'overdue']),
      ),
    )
    .orderBy(desc(clocks.createdAt), desc(clocks.id))
    .limit(1)
    .for('update')
  return open ?? null
}

export async function certificateFilings(db: DbOrTx, applicationId: string) {
  return await db
    .select()
    .from(followUpFilings)
    .where(
      and(
        eq(followUpFilings.applicationId, applicationId),
        eq(followUpFilings.kind, 'restriction_certificate'),
      ),
    )
    .orderBy(asc(followUpFilings.createdAt), asc(followUpFilings.id))
}

export async function unreleasedCertificateId(
  db: DbOrTx,
  applicationId: string,
): Promise<string | null> {
  const filings = await certificateFilings(db, applicationId)
  const outright = await db
    .select({ id: followUpReleases.releasesFilingId })
    .from(followUpReleases)
    .where(eq(followUpReleases.applicationId, applicationId))
  const released = new Set([
    ...filings.map((f) => f.releasesFilingId),
    ...outright.map((r) => r.id),
  ])
  return filings.filter((f) => !released.has(f.id)).at(-1)?.id ?? null
}
