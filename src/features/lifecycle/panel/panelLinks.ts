import { and, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appeals, applications, projectCases, projects, townCases } from '@/db/schema'
import { applicationVisibleTo, projectVisibleTo } from '@/features/access/predicates'
import type { Actor } from '@/features/auth/actor'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { type CaseLinkRow, linkKindOf, linksOf } from '@/features/lifecycle/links/caseLinks'
import { activePack } from '@/features/packs/registry'
import { formatCivilDate } from '@/lib/formatDate'

export interface PanelLink {
  kind: string
  label: string
  open: boolean
  text: string
}

const UNNAMED: Readonly<Record<CaseKind, string>> = {
  application: 'an application',
  enforcement_case: 'an enforcement case',
  enforcement_order: 'an enforcement order',
  citation: 'a citation',
  inspection: 'an inspection',
  records_request: 'a records request',
  appeal: 'an appeal',
  project_case: 'a project',
  town_case: 'a town case',
  recorded_instrument: 'a recorded instrument',
}

async function applicationName(db: DbOrTx, id: string, viewer: Actor): Promise<string | null> {
  const [row] = await db
    .select({ number: applications.number })
    .from(applications)
    .where(and(eq(applications.id, id), applicationVisibleTo(viewer)))
  return row?.number ?? null
}

async function townCaseName(db: DbOrTx, id: string, viewer: Actor): Promise<string | null> {
  if (viewer.kind !== 'staff') return null
  const [row] = await db
    .select({ number: townCases.number })
    .from(townCases)
    .where(eq(townCases.id, id))
  return row?.number ?? null
}

async function projectCaseName(db: DbOrTx, id: string, viewer: Actor): Promise<string | null> {
  const [row] = await db
    .select({ title: projects.title })
    .from(projectCases)
    .innerJoin(projects, eq(projects.id, projectCases.projectId))
    .where(and(eq(projectCases.id, id), projectVisibleTo(viewer)))
  return row?.title ?? null
}

async function appealName(db: DbOrTx, id: string): Promise<string | null> {
  const [row] = await db
    .select({ routeKey: appeals.routeKey })
    .from(appeals)
    .where(eq(appeals.id, id))
  if (row === undefined) return null
  return activePack().appealRoutes.find((r) => r.key === row.routeKey)?.label ?? null
}

async function nameOf(db: DbOrTx, other: CaseRef, viewer: Actor): Promise<string> {
  const named =
    other.kind === 'application'
      ? await applicationName(db, other.id, viewer)
      : other.kind === 'town_case'
        ? await townCaseName(db, other.id, viewer)
        : other.kind === 'project_case'
          ? await projectCaseName(db, other.id, viewer)
          : other.kind === 'appeal'
            ? await appealName(db, other.id)
            : null
  return named ?? UNNAMED[other.kind]
}

function otherEnd(link: CaseLinkRow, ref: CaseRef): CaseRef {
  const fromHere = link.fromKind === ref.kind && link.fromId === ref.id
  return fromHere ? { kind: link.toKind, id: link.toId } : { kind: link.fromKind, id: link.fromId }
}

export async function panelLinks(db: DbOrTx, ref: CaseRef, viewer: Actor): Promise<PanelLink[]> {
  const out: PanelLink[] = []
  for (const link of await linksOf(db, ref)) {
    const label = linkKindOf(link.linkKind)?.label ?? link.linkKind
    const name = await nameOf(db, otherEnd(link, ref), viewer)
    const ended = link.endedOn === null ? '' : `, ended ${formatCivilDate(link.endedOn)}`
    out.push({
      kind: link.linkKind,
      label,
      open: link.endedOn === null,
      text: `${label}: ${name}, ${formatCivilDate(link.createdOn)}${ended}.`,
    })
  }
  return out
}
