import { and, asc, eq, or, type SQL, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, hearings } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadPack } from '@/features/packs/loadPack'
import { shapeOf } from '@/features/packs/schema/linkKindFields'

export type HearingRow = typeof hearings.$inferSelect

const SERVED_CATEGORIES = ['intake', 'open'] as const

export function hearingOwner(hearing: Pick<HearingRow, 'caseKind' | 'caseId'>): CaseRef {
  return { kind: hearing.caseKind, id: hearing.caseId }
}

function projectMemberLinkKeys(): string[] {
  return (loadPack().linkKinds ?? [])
    .filter((k) => shapeOf(k) === 'project' && k.from === 'project_case' && k.to === 'application')
    .map((k) => k.key)
}

function heardClassifications(): string[] {
  return loadPack()
    .classifications.filter((c) => c.boardKind !== null)
    .map((c) => c.key)
}

const listOf = (values: readonly string[]) =>
  sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )

function noticedMember(noticeSetId: SQL, applicationId: SQL): SQL {
  return sql`exists (select 1 from notice_set_members nm
    where nm.application_id = ${applicationId}
      and nm.notice_set_id = (with recursive chain(id, inherited_from) as (
        select ns.id, ns.inherited_from from notice_sets ns where ns.id = ${noticeSetId}
        union all
        select p.id, p.inherited_from from notice_sets p join chain c on p.id = c.inherited_from
      ) select id from chain where inherited_from is null))`
}

export function servedMemberSql(
  projectCaseId: SQL,
  applicationId: SQL,
  noticeSetId: SQL | null = null,
): SQL {
  const keys = projectMemberLinkKeys()
  const heard = heardClassifications()
  if (keys.length === 0 || heard.length === 0) return sql`false`
  const noticed = noticeSetId === null ? sql`true` : noticedMember(noticeSetId, sql`cl.to_id`)
  return sql`exists (select 1 from case_links cl
    join applications ma on ma.id = cl.to_id
    join config_versions mt on mt.id::text = ma.config_pins ->> 'applicationType'
    where cl.link_kind in (${listOf(keys)}) and cl.from_kind = 'project_case'
      and cl.from_id = ${projectCaseId} and cl.to_kind = 'application'
      and cl.to_id = ${applicationId} and cl.ended_on is null
      and ma.state_category in (${listOf(SERVED_CATEGORIES)})
      and mt.body ->> 'classification' in (${listOf(heard)})
      and ${noticed})`
}

export function hearingServesSql(applicationId: SQL): SQL {
  return or(
    sql`${hearings.applicationId} = ${applicationId}`,
    and(
      eq(hearings.caseKind, 'project_case'),
      servedMemberSql(sql`${hearings.caseId}`, applicationId, sql`${hearings.noticeSetId}`),
    ),
  ) as SQL
}

export function servesApplication(applicationId: string): SQL {
  return hearingServesSql(sql`${applicationId}::uuid`)
}

export async function hearingsServing(db: DbOrTx, applicationId: string): Promise<HearingRow[]> {
  return await db
    .select()
    .from(hearings)
    .where(servesApplication(applicationId))
    .orderBy(asc(hearings.createdAt), asc(hearings.id))
}

export async function applicationsServedBy(db: DbOrTx, owner: CaseRef): Promise<string[]> {
  if (owner.kind === 'application') return [owner.id]
  if (owner.kind !== 'project_case') return []
  const rows = await db
    .select({ id: applications.id })
    .from(applications)
    .where(servedMemberSql(sql`${owner.id}::uuid`, sql`${applications.id}`))
    .orderBy(asc(applications.id))
  return rows.map((r) => r.id)
}

export async function applicationsServedByHearing(
  db: DbOrTx,
  hearing: Pick<HearingRow, 'id' | 'caseKind' | 'caseId'>,
): Promise<string[]> {
  if (hearing.caseKind !== 'project_case')
    return await applicationsServedBy(db, hearingOwner(hearing))
  const rows = await db
    .select({ id: applications.id })
    .from(applications)
    .innerJoin(hearings, eq(hearings.id, hearing.id))
    .where(
      servedMemberSql(
        sql`${hearings.caseId}`,
        sql`${applications.id}`,
        sql`${hearings.noticeSetId}`,
      ),
    )
    .orderBy(asc(applications.id))
  return rows.map((r) => r.id)
}

export async function servedNoticeSets(db: DbOrTx, applicationId: string): Promise<string[]> {
  const served = await hearingsServing(db, applicationId)
  return [...new Set(served.map((h) => h.noticeSetId))]
}
