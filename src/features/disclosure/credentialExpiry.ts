import { and, asc, eq, inArray, isNull, lt } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { caseDisclosures, caseSubjectParties, registeredParties } from '@/db/schema'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import type { DisclosureRule } from '@/features/packs/schema/disclosureRules'
import type { CivilDate } from '@/types/civilDate'

export function dependsOnCredential(rule: DisclosureRule): boolean {
  return JSON.stringify(rule.disclosable).includes('"credentialValid":true')
}

export async function disclosedWithExpiredCredential(
  tx: Tx,
  kinds: readonly CaseKind[],
  today: CivilDate,
): Promise<CaseRef[]> {
  if (kinds.length === 0) return []
  return await tx
    .selectDistinct({ kind: caseSubjectParties.caseKind, id: caseSubjectParties.caseId })
    .from(caseSubjectParties)
    .innerJoin(registeredParties, eq(registeredParties.id, caseSubjectParties.partyId))
    .innerJoin(
      caseDisclosures,
      and(
        eq(caseDisclosures.caseKind, caseSubjectParties.caseKind),
        eq(caseDisclosures.caseId, caseSubjectParties.caseId),
        eq(caseDisclosures.source, 'rule'),
        eq(caseDisclosures.disclosed, true),
        isNull(caseDisclosures.supersededAt),
      ),
    )
    .where(
      and(
        inArray(caseSubjectParties.caseKind, [...kinds]),
        lt(registeredParties.credentialExpiresOn, today),
      ),
    )
    .orderBy(asc(caseSubjectParties.caseKind), asc(caseSubjectParties.caseId))
}
