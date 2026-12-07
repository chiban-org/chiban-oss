import { and, asc, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { caseLinks, hearings } from '@/db/schema'
import { loadApplicationContext } from '@/features/applications/context'
import { boardOfApplication } from '@/features/boards/boardOf'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { shapeOf } from '@/features/packs/schema/linkKindFields'

export type HearingRow = typeof hearings.$inferSelect

export function hearingOwner(hearing: Pick<HearingRow, 'caseKind' | 'caseId'>): CaseRef {
  return { kind: hearing.caseKind, id: hearing.caseId }
}

function projectMemberLinkKeys(): string[] {
  return (loadPack().linkKinds ?? [])
    .filter((k) => shapeOf(k) === 'project' && k.from === 'project_case' && k.to === 'application')
    .map((k) => k.key)
}

function openMemberLinks(keys: string[]): SQL | undefined {
  return and(
    inArray(caseLinks.linkKind, keys),
    eq(caseLinks.fromKind, 'project_case'),
    eq(caseLinks.toKind, 'application'),
    isNull(caseLinks.endedOn),
  )
}

const UNBOUNDED = new AbortController().signal

async function heardByABoard(db: DbOrTx, applicationId: string): Promise<boolean> {
  const app = await loadApplicationContext(db, applicationId, UNBOUNDED)
  return app !== null && boardOfApplication(app) !== null
}

export async function servesApplication(db: DbOrTx, applicationId: string): Promise<SQL> {
  const own = eq(hearings.applicationId, applicationId)
  const keys = projectMemberLinkKeys()
  if (keys.length === 0 || !(await heardByABoard(db, applicationId))) return own
  const projects = sql`select ${caseLinks.fromId} from ${caseLinks} where ${and(
    openMemberLinks(keys),
    eq(caseLinks.toId, applicationId),
  )}`
  return or(
    own,
    and(eq(hearings.caseKind, 'project_case'), sql`${hearings.caseId} in (${projects})`),
  ) as SQL
}

export async function hearingsServing(db: DbOrTx, applicationId: string): Promise<HearingRow[]> {
  return await db
    .select()
    .from(hearings)
    .where(await servesApplication(db, applicationId))
    .orderBy(asc(hearings.createdAt), asc(hearings.id))
}

export async function applicationsServedBy(db: DbOrTx, owner: CaseRef): Promise<string[]> {
  if (owner.kind === 'application') return [owner.id]
  if (owner.kind !== 'project_case') return []
  const keys = projectMemberLinkKeys()
  if (keys.length === 0) return []
  const rows = await db
    .selectDistinct({ id: caseLinks.toId })
    .from(caseLinks)
    .where(and(openMemberLinks(keys), eq(caseLinks.fromId, owner.id)))
    .orderBy(asc(caseLinks.toId))
  const heard: string[] = []
  for (const { id } of rows) if (await heardByABoard(db, id)) heard.push(id)
  return heard
}

export async function applicationsServedByHearing(
  db: DbOrTx,
  hearing: Pick<HearingRow, 'caseKind' | 'caseId'>,
): Promise<string[]> {
  return await applicationsServedBy(db, hearingOwner(hearing))
}

export async function servedNoticeSets(db: DbOrTx, applicationId: string): Promise<string[]> {
  const served = await hearingsServing(db, applicationId)
  return [...new Set(served.map((h) => h.noticeSetId))]
}
