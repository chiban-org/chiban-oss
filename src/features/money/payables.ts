import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Tx } from '@/db/client'
import { townPayables } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { PayableKind, PayableKindRule } from '@/features/packs/schema/vocabulary/refunds'
import type { CivilDate } from '@/types/civilDate'

export interface NewPayable {
  case: CaseRef
  kind: PayableKind
  sourceKey: string
  principalCents: number
  ledgerRefundableCents: number
  accrual?: { value: unknown; from: CivilDate }
  byTransitionId?: string | null
}

export async function insertPayable(tx: Tx, input: NewPayable): Promise<string> {
  const [row] = await tx
    .insert(townPayables)
    .values({
      caseKind: input.case.kind,
      caseId: input.case.id,
      kind: input.kind,
      sourceKey: input.sourceKey,
      principalCents: input.principalCents,
      ledgerRefundableCents: input.ledgerRefundableCents,
      accrual: input.accrual?.value ?? null,
      accruesFrom: input.accrual?.from ?? null,
      createdByTransitionId: input.byTransitionId ?? null,
    })
    .returning({ id: townPayables.id })
  if (row === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'Payable insert returned no row')
  return row.id
}

export function payeeAnyoneFor(
  kinds: readonly PayableKindRule[] | undefined,
  kind: PayableKind,
): boolean {
  return (kinds ?? []).some((k) => k.kind === kind && k.payeeAnyone === true)
}
