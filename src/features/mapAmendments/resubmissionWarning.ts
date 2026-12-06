import { and, desc, eq, gte, isNull, lte, ne, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, operationOfLawOutcomes, projects } from '@/db/schema'
import { type ApplicationContext, loadApplicationContext } from '@/features/applications/context'
import { classificationOfApplication } from '@/features/decisions/hearingOptional'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import { loadPack } from '@/features/packs/loadPack'
import type {
  LocalOptionsDeclaration,
  LocalOptionValues,
  ProceedingClassification,
} from '@/features/packs/schema'
import { formatCivilDate } from '@/lib/formatDate'
import { addMonthsClamped, type CivilDate } from '@/types/civilDate'

export type ResubmissionBar = NonNullable<ProceedingClassification['resubmissionBar']>

export interface PriorDenial {
  number: string
  decidedOn: CivilDate
}

const YEARS = ['one year', 'two years', 'three years', 'four years', 'five years']

export function applicableResubmissionBar(
  classification: ProceedingClassification,
  options: LocalOptionValues,
  declaration: LocalOptionsDeclaration,
): ResubmissionBar | null {
  const bar = classification.resubmissionBar
  if (bar === undefined || !conditionHolds(bar.appliesWhen, options, declaration)) return null
  return bar
}

export function barWindowStart(bar: ResubmissionBar, receivedDate: CivilDate): CivilDate {
  return addMonthsClamped(receivedDate, -bar.months)
}

function periodText(months: number): string {
  const years = YEARS[months / 12 - 1]
  if (months % 12 === 0 && years !== undefined) return years
  return months === 1 ? 'one month' : `${String(months)} months`
}

function withArticle(label: string): string {
  const lower = `${label.charAt(0).toLowerCase()}${label.slice(1)}`
  return /^[aeiou]/.test(lower) ? `An ${lower}` : `A ${lower}`
}

export function resubmissionWarningText(
  bar: { months: number; citation: { label: string } },
  classification: { label: string },
  denial: PriorDenial,
): string {
  return `${withArticle(classification.label)} on this parcel was denied on ${formatCivilDate(denial.decidedOn)} (${denial.number}). The town's ordinance may bar an identical amendment for ${periodText(bar.months)} (${bar.citation.label}). Filing is not blocked.`
}

async function priorDenials(db: DbOrTx, app: ApplicationContext, from: CivilDate, to: CivilDate) {
  const [project] = await db
    .select({ parcelId: projects.parcelId })
    .from(projects)
    .where(eq(projects.id, app.projectId))
  if (project === undefined) return []
  const deniedOn = sql<
    string | null
  >`coalesce(${operationOfLawOutcomes.legalEffectiveOn}, ${applications.decidedOn})`
  return await db
    .select({ id: applications.id, number: applications.number, decidedOn: deniedOn })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .leftJoin(
      operationOfLawOutcomes,
      and(
        eq(operationOfLawOutcomes.applicationId, applications.id),
        isNull(operationOfLawOutcomes.supersededAt),
      ),
    )
    .where(
      and(
        eq(projects.parcelId, project.parcelId),
        ne(applications.id, app.id),
        eq(applications.state, 'denied'),
        gte(deniedOn, from),
        lte(deniedOn, to),
      ),
    )
    .orderBy(desc(deniedOn), desc(applications.seq))
}

export async function resubmissionWarning(
  db: DbOrTx,
  app: ApplicationContext,
): Promise<string | null> {
  const signal = new AbortController().signal
  const classification = classificationOfApplication(app)
  if (classification === undefined || app.receivedDate === null) return null
  const bar = applicableResubmissionBar(
    classification,
    optionSnapshotOf(app),
    loadPack().localOptions,
  )
  if (bar === null) return null
  const candidates = await priorDenials(
    db,
    app,
    barWindowStart(bar, app.receivedDate),
    app.receivedDate,
  )
  for (const candidate of candidates) {
    const other = await loadApplicationContext(db, candidate.id, signal)
    if (other?.typeBody.classification !== classification.key || candidate.decidedOn === null) {
      continue
    }
    return resubmissionWarningText(bar, classification, {
      number: candidate.number,
      decidedOn: candidate.decidedOn as CivilDate,
    })
  }
  return null
}
