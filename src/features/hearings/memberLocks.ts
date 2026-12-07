import { inArray } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { applications } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { applicationsServedBy } from '@/features/hearings/caseOwner'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CaseRow, lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { err, ok } from '@/types/result'

const MEMBER_SET_ATTEMPTS = 3

async function keyShareMembers(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return
  await tx
    .select({ id: applications.id })
    .from(applications)
    .where(inArray(applications.id, [...ids]))
    .orderBy(applications.id)
    .for('key share')
}

export async function lockOwnerAfterMembers(tx: Tx, owner: CaseRef): Promise<CaseRow | null> {
  if (owner.kind !== 'project_case') return await lockCaseRow(tx, owner)
  for (let attempt = 1; ; attempt++) {
    const seen = await applicationsServedBy(tx, owner)
    const locked = await transactionResult(tx, async (sp) => {
      await keyShareMembers(sp, seen)
      const row = await lockCaseRow(sp, owner)
      const now = await applicationsServedBy(sp, owner)
      const settled = attempt === MEMBER_SET_ATTEMPTS || now.every((id) => seen.includes(id))
      return settled ? ok(row) : err('members_changed' as const)
    })
    if (locked.ok) return locked.value
  }
}
