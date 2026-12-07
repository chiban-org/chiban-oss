import type { Tx } from '@/db/client'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { ensureProjectCase, linkMember, projectLifecycleOf } from '@/features/projects/projectCases'
import type { CivilDate } from '@/types/civilDate'

export async function linkToProjectCase(
  tx: Tx,
  ref: CaseRef,
  on: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  if (ref.kind !== 'application' || projectLifecycleOf() === null) return
  const projectId = (await loadCaseRow(tx, ref))?.projectId ?? null
  if (projectId === null) return
  const project = await ensureProjectCase(tx, projectId, on, signal)
  if (project !== null) await linkMember(tx, project, ref, on)
}
