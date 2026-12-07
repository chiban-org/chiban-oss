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
