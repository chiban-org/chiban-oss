import { and, eq, gte, lte, sql } from 'drizzle-orm'
import type { DbOrTx, Tx } from '@/db/client'
import { caseCertificates } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { CertificateKind } from '@/features/packs/schema/vocabulary/stepsCertificates'
import type { CivilDate } from '@/types/civilDate'

export type CertificateError = 'certificate_exists'

export function certificateKindIn(
  kinds: readonly CertificateKind[] | undefined,
  key: string,
): CertificateKind | undefined {
  return (kinds ?? []).find((k) => k.key === key)
}

export function certificateNumber(kind: CertificateKind, year: string, sequence: number): string {
  return `${kind.numberPrefix}-${year}-${String(sequence)}`
}

export async function certificateIssued(
  db: DbOrTx,
  ref: CaseRef,
  certificateKind: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: caseCertificates.id })
    .from(caseCertificates)
    .where(
      and(
        eq(caseCertificates.caseKind, ref.kind),
        eq(caseCertificates.caseId, ref.id),
        eq(caseCertificates.certificateKind, certificateKind),
      ),
    )
  return row !== undefined
}

export async function nextCertificateNumber(
  tx: Tx,
  kind: CertificateKind,
  issuedOn: CivilDate,
): Promise<string> {
  const year = issuedOn.slice(0, 4)
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`case_certificates:${kind.key}:${year}`}))`,
  )
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(caseCertificates)
    .where(
      and(
        eq(caseCertificates.certificateKind, kind.key),
        gte(caseCertificates.issuedOn, `${year}-01-01`),
        lte(caseCertificates.issuedOn, `${year}-12-31`),
      ),
    )
  return certificateNumber(kind, year, (row?.count ?? 0) + 1)
}

export async function certificateProblems(
  db: DbOrTx,
  ref: CaseRef,
  effects: readonly Readonly<Record<string, unknown>>[],
): Promise<CertificateError[]> {
  const out: CertificateError[] = []
  for (const effect of effects) {
    if (effect.type !== 'issue_certificate') continue
    if (await certificateIssued(db, ref, effect.certificate as string)) {
      out.push('certificate_exists')
    }
  }
  return out
}

export const CERTIFICATE_COPY = {
  certificate_exists: 'This certificate has already been issued on this case.',
} as const
