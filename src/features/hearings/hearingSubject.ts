import type { DbOrTx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { applicationsServedByHearing, type HearingRow } from '@/features/hearings/caseOwner'
import { HEARING_KIND_LABELS } from '@/features/hearings/labels'

export async function hearingSubject(
  db: DbOrTx,
  hearing: Pick<HearingRow, 'id' | 'caseKind' | 'caseId' | 'kind'>,
  signal: AbortSignal,
): Promise<string> {
  const served = await applicationsServedByHearing(db, hearing)
  const names: string[] = []
  for (const id of served) {
    const app = await loadApplicationContext(db, id, signal)
    names.push(`${app?.typeBody.label ?? 'Application'} ${app?.number ?? ''}`.trim())
  }
  const subject = names.length === 0 ? 'Application' : names.join(', ')
  return `${HEARING_KIND_LABELS[hearing.kind]}: ${subject}`
}
