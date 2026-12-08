import { eq } from 'drizzle-orm'
import type { Db, DbOrTx } from '@/db/client'
import { projectCases } from '@/db/schema'
import { canViewProject } from '@/features/access/queries'
import { appealVisibility, loadAppealCaseView } from '@/features/appeals/appealCaseView'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { type CasePanelView, loadCasePanel } from './casePanelView'
import { hasKindVisibility, kindCaseVisibility } from './kindVisibility'

async function projectCaseVisible(
  db: DbOrTx,
  actor: Actor,
  id: string,
  signal: AbortSignal,
): Promise<boolean | null> {
  const [row] = await db
    .select({ projectId: projectCases.projectId })
    .from(projectCases)
    .where(eq(projectCases.id, id))
  if (row === undefined) return null
  return await canViewProject(db, actor, row.projectId, signal)
}

export async function caseVisibility(
  db: DbOrTx,
  ref: CaseRef,
  actor: Actor,
  signal: AbortSignal,
): Promise<'visible' | 'forbidden' | null> {
  if (ref.kind === 'appeal') return await appealVisibility(db, actor, ref.id, signal)
  if (ref.kind === 'project_case') {
    const visible = await projectCaseVisible(db, actor, ref.id, signal)
    return visible === null ? null : visible ? 'visible' : 'forbidden'
  }
  if (hasKindVisibility(ref.kind)) return await kindCaseVisibility(db, ref, actor, signal)
  return ref.kind === 'town_case' ? 'visible' : null
}

export async function viewableCasePanel(
  db: Db,
  ref: CaseRef,
  actor: Actor,
  signal: AbortSignal,
): Promise<CasePanelView | 'forbidden' | null> {
  if (ref.kind === 'appeal') {
    const view = await loadAppealCaseView(db, actor, ref.id, signal)
    return view === 'forbidden' || view === null ? view : view.panel
  }
  if (ref.kind === 'project_case') {
    const visible = await projectCaseVisible(db, actor, ref.id, signal)
    if (visible !== true) return visible === null ? null : 'forbidden'
    return await loadCasePanel(db, ref, actor, signal)
  }
  if (hasKindVisibility(ref.kind)) {
    const visible = await kindCaseVisibility(db, ref, actor, signal)
    if (visible !== 'visible') return visible
  } else if (ref.kind !== 'town_case') {
    return null
  }
  return await loadCasePanel(db, ref, actor, signal)
}
