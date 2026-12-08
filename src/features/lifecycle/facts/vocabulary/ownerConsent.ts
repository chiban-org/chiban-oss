import { and, asc, eq, isNull } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseTransitions } from '@/db/schema'
import { applicantParcelIds } from '@/features/abutters/applicantParcels'
import { parcelOfApplication } from '@/features/areas/pinArea'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import type { OwnerConsentCondition } from '@/features/lifecycle/vocabulary/caseFacts/ownerConsentFact'
import { packUsesFact } from '@/features/lifecycle/vocabulary/caseFacts/packUses'
import type { VocabularyAnswers } from '@/features/lifecycle/vocabulary/types'

export async function caseParcels(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<string[]> {
  if (ref.kind !== 'application') return []
  const listed = await applicantParcelIds(db, ref.id, signal)
  if (listed.length > 0) return listed
  const project = await parcelOfApplication(db, ref.id)
  return project === null ? [] : [project]
}

async function consentByParcel(db: DbOrTx, ref: CaseRef): Promise<Map<string, boolean>> {
  const rows = await db
    .select({ payload: caseTransitions.payload })
    .from(caseTransitions)
    .where(
      and(
        eq(caseTransitions.caseKind, ref.kind),
        eq(caseTransitions.caseId, ref.id),
        eq(caseTransitions.stepType, 'owner_consent'),
        isNull(caseTransitions.supersededBy),
        isNull(caseTransitions.supersededAt),
      ),
    )
    .orderBy(asc(caseTransitions.seq))
  const latest = new Map<string, boolean>()
  for (const row of rows) {
    const payload = row.payload as { parcel_id?: unknown; consented?: unknown }
    if (typeof payload.parcel_id === 'string') {
      latest.set(payload.parcel_id, payload.consented === true)
    }
  }
  return latest
}

export async function loadOwnerConsentAnswers(
  db: DbOrTx,
  ref: CaseRef,
  signal: AbortSignal,
): Promise<VocabularyAnswers> {
  if (!packUsesFact('ownerConsent')) return {}
  const parcels = await caseParcels(db, ref, signal)
  const consents = await consentByParcel(db, ref)
  const consenting = parcels.filter((p) => consents.get(p) === true).length
  return {
    'ownerConsent:all': parcels.length > 0 && consenting === parcels.length,
    'ownerConsent:any': consenting > 0,
    'ownerConsent:none': consenting === 0,
  }
}

export function ownerConsentHolds(ctx: CaseFactContext, cond: OwnerConsentCondition): boolean {
  return ctx.vocabulary?.[`ownerConsent:${cond.quantifier}`] === true
}
