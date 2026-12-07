import { and, asc, desc, eq, inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, townCases } from '@/db/schema'
import { applicationVisibleTo } from '@/features/access/predicates'
import type { Actor } from '@/features/auth/actor'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { caseStatusOf } from '@/features/lifecycle/caseStatus'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { CivilDate } from '@/types/civilDate'
import { townLifecycleLabel, townLifecycles } from './townCases'

export interface TownCaseLine {
  id: string
  number: string
  subject: string
  kindLabel: string
  filedOn: CivilDate
  status: string
}

export interface ReachedApplication {
  id: string
  number: string
  linkLabel: string
}

export interface TownCaseView extends TownCaseLine {
  applicantName: string | null
  reaches: ReachedApplication[]
}

function kindLabelOf(lifecycleKey: string): string {
  const lifecycle = townLifecycles().find((l) => l.key === lifecycleKey)
  return lifecycle === undefined ? lifecycleKey : townLifecycleLabel(lifecycle)
}

async function statusOf(db: DbOrTx, id: string): Promise<string> {
  const row = await loadCaseRow(db, { kind: 'town_case', id })
  return row === null || row.state === PRE_FILING_STATE ? 'Not opened' : caseStatusOf(row).label
}

type TownCaseRow = typeof townCases.$inferSelect

async function lineOf(db: DbOrTx, row: TownCaseRow): Promise<TownCaseLine> {
  return {
    id: row.id,
    number: row.number,
    subject: row.subject,
    kindLabel: kindLabelOf(row.lifecycleKey),
    filedOn: row.filedOn as CivilDate,
    status: await statusOf(db, row.id),
  }
}

export async function townCaseLines(db: DbOrTx): Promise<TownCaseLine[]> {
  const rows = await db
    .select()
    .from(townCases)
    .orderBy(desc(townCases.filedOn), desc(townCases.number))
  return await Promise.all(rows.map((r) => lineOf(db, r)))
}

async function reachedApplications(
  db: DbOrTx,
  id: string,
  viewer: Actor,
): Promise<ReachedApplication[]> {
  const links = (await linksOf(db, { kind: 'town_case', id })).filter(
    (l) => l.fromId === id && l.toKind === 'application' && l.endedOn === null,
  )
  if (links.length === 0) return []
  const labels = new Map((loadPack().linkKinds ?? []).map((k) => [k.key, k.label]))
  const numbers = new Map(
    (
      await db
        .select({ id: applications.id, number: applications.number })
        .from(applications)
        .where(
          and(
            inArray(
              applications.id,
              links.map((l) => l.toId),
            ),
            applicationVisibleTo(viewer),
          ),
        )
        .orderBy(asc(applications.number))
    ).map((a) => [a.id, a.number]),
  )
  return links.flatMap((l) => {
    const number = numbers.get(l.toId)
    return number === undefined
      ? []
      : [{ id: l.toId, number, linkLabel: labels.get(l.linkKind) ?? l.linkKind }]
  })
}

export async function townCaseView(
  db: DbOrTx,
  id: string,
  viewer: Actor,
): Promise<TownCaseView | null> {
  const [row] = await db.select().from(townCases).where(eq(townCases.id, id))
  if (row === undefined) return null
  return {
    ...(await lineOf(db, row)),
    applicantName: row.applicantName,
    reaches: await reachedApplications(db, id, viewer),
  }
}
