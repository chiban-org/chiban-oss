import { and, asc, eq, isNotNull, isNull, ne } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { applications, caseLinks, projectCases, projects } from '@/db/schema'
import type { SystemActor } from '@/features/audit/actorRef'
import { type CaseRef, PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { linkCases } from '@/features/lifecycle/links/caseLinks'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { lockCaseRow } from '@/features/lifecycle/store/caseRow'
import { lockClosuresShared } from '@/features/officeClosures/closureLock'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'
import type { CivilDate } from '@/types/civilDate'

const PROJECT_CASE_OPENER: SystemActor = { kind: 'system', job: 'project-case' }

export function projectLifecycleOf(pack: Pack = loadPack()): Lifecycle | null {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'project_case')
  const key = declared[0]?.key
  const versions = declared.filter((l) => l.key === key)
  return versions.reduce<Lifecycle | null>(
    (latest, l) => (latest === null || l.version > latest.version ? l : latest),
    null,
  )
}

export function projectMemberKinds(pack: Pack = loadPack()): LinkKind[] {
  return (pack.linkKinds ?? []).filter(
    (k) => shapeOf(k) === 'project' && k.from === 'project_case' && k.to === 'application',
  )
}

export async function projectCaseOf(db: DbOrTx, projectId: string): Promise<CaseRef | null> {
  const [row] = await db
    .select({ id: projectCases.id })
    .from(projectCases)
    .where(eq(projectCases.projectId, projectId))
  return row === undefined ? null : { kind: 'project_case', id: row.id }
}

async function lockProjectRow(tx: Tx, projectId: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .for('no key update')
  return row !== undefined
}

export async function linkMember(
  tx: Tx,
  project: CaseRef,
  member: CaseRef,
  on: CivilDate,
): Promise<void> {
  for (const kind of projectMemberKinds()) {
    const [open] = await tx
      .select({ id: caseLinks.id })
      .from(caseLinks)
      .where(
        and(
          eq(caseLinks.linkKind, kind.key),
          eq(caseLinks.fromId, project.id),
          eq(caseLinks.toKind, member.kind),
          eq(caseLinks.toId, member.id),
          isNull(caseLinks.endedOn),
        ),
      )
    if (open !== undefined) continue
    await linkCases(tx, {
      linkKind: kind.key,
      from: project,
      to: member,
      targetTransitionId: null,
      createdOn: on,
    })
  }
}

async function linkFiledMembers(tx: Tx, project: CaseRef, projectId: string, on: CivilDate) {
  const filed = await tx
    .select({ id: applications.id })
    .from(applications)
    .where(
      and(
        eq(applications.projectId, projectId),
        ne(applications.state, PRE_FILING_STATE),
        isNotNull(applications.lifecycleKey),
      ),
    )
    .orderBy(asc(applications.id))
  for (const app of filed) await linkMember(tx, project, { kind: 'application', id: app.id }, on)
}

async function openProjectCase(
  tx: Tx,
  input: { projectId: string; lifecycle: Lifecycle; on: CivilDate },
  signal: AbortSignal,
): Promise<CaseRef> {
  const { projectId, lifecycle, on } = input
  const [made] = await tx
    .insert(projectCases)
    .values({
      projectId,
      lifecycleKey: lifecycle.key,
      lifecycleVersion: lifecycle.version,
      state: PRE_FILING_STATE,
      stateCategory: 'intake',
      createdOn: on,
    })
    .returning({ id: projectCases.id })
  const ref: CaseRef = { kind: 'project_case', id: made?.id ?? '' }
  const opened = await openCase(
    tx,
    PROJECT_CASE_OPENER,
    { case: ref, onDate: on, expectedRowVersion: 0 },
    signal,
  )
  if (!opened.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, 'The project case could not be opened', {
      projectId,
      error: opened.error,
    })
  }
  await linkFiledMembers(tx, ref, projectId, on)
  return ref
}

export async function ensureProjectCase(
  tx: Tx,
  projectId: string,
  on: CivilDate,
  signal: AbortSignal,
): Promise<CaseRef | null> {
  const lifecycle = projectLifecycleOf()
  if (lifecycle === null) return null
  await lockClosuresShared(tx)
  if (!(await lockProjectRow(tx, projectId))) return null
  const existing = await projectCaseOf(tx, projectId)
  if (existing === null) return await openProjectCase(tx, { projectId, lifecycle, on }, signal)
  await lockCaseRow(tx, existing)
  return existing
}
