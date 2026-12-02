import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { regionalImpactParties } from '@/db/schema'
import { suggestionText } from '@/features/boards/desPanelText'
import type { BoardPanelData } from '@/features/boards/panelData'
import { suggestProximity } from '@/features/boards/proximitySuggestion'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { answerOf, type DeterminationAnswerRow } from '@/features/determinations/answers'
import {
  packDeterminations,
  proximityDetermination,
  regionalImpactDetermination,
} from '@/features/determinations/declared'
import { noticeRequirementRules } from '@/features/notices/requirementsFor'
import { packRoles } from '@/features/packs/roles'
import type {
  Determination,
  DeterminationAnswer,
  NoticeRequirementRule,
  ProceedingClassification,
} from '@/features/packs/schema'

const DETERMINATION_TEXT: Readonly<Record<string, string>> = {
  yes: 'Regional impact: yes',
  no: 'Regional impact: no',
  previously_determined: 'Regional impact: previously determined by another board',
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`
}

function regionalSummary(text: string | null, names: string[]): string {
  if (text === null) return 'Regional impact has not been determined.'
  return names.length === 0 ? `${text}.` : `${text}. Affected municipalities: ${joinNames(names)}.`
}

async function loadRegional(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<BoardPanelData['regional']> {
  const contacts = await getRegionalContacts(db, signal)
  const answer = await answerOf(db, applicationId, regionalImpactDetermination())
  const parties = await db
    .select()
    .from(regionalImpactParties)
    .where(eq(regionalImpactParties.applicationId, applicationId))
  const text = answer === null ? null : (DETERMINATION_TEXT[answer.answer] ?? null)
  return {
    applies: packRoles().rules.regionalImpactDetermination !== null,
    text,
    summary: regionalSummary(
      text,
      contacts.municipalities
        .filter((m) => parties.some((p) => p.municipalityKey === m.key))
        .map((m) => m.name)
        .sort(),
    ),
    options: contacts.municipalities.map((m) => ({ key: m.key, name: m.name })),
    chosen: parties.map((p) => p.municipalityKey),
  }
}

export interface DeterminationView {
  key: string
  label: string
  recordPrompt: string | null
  answers: readonly { key: string; label: string; requires: DeterminationAnswer['requires'] }[]
  recordedText: string | null
  missingText: string
  current: { answer: string; supplierKey: string }
  suggestion: { text: string; distanceText: string; answer: string | null } | null
  suppliers: readonly { key: string; name: string }[]
}

function recordedTextOf(
  determination: Determination,
  row: DeterminationAnswerRow | null,
  suppliers: readonly { key: string; name: string }[],
): string | null {
  const answer = determination.answers.find((a) => a.key === row?.answer)
  if (row === null || answer === undefined) return null
  if (answer.requires !== 'supplier') return answer.recordedText
  const name = suppliers.find((s) => s.key === row.supplierKey)?.name
  return `${answer.recordedText} Supplier: ${name ?? row.supplierKey ?? 'not named'}.`
}

export function viewOf(
  determination: Determination,
  row: DeterminationAnswerRow | null,
  suggestion: DeterminationView['suggestion'],
  suppliers: readonly { key: string; name: string }[],
): DeterminationView {
  return {
    key: determination.key,
    label: determination.label,
    recordPrompt: determination.recordPrompt,
    answers: determination.answers.map((a) => ({
      key: a.key,
      label: a.label,
      requires: a.requires,
    })),
    recordedText: recordedTextOf(determination, row, suppliers),
    missingText: determination.missingText,
    current: { answer: row?.answer ?? '', supplierKey: row?.supplierKey ?? '' },
    suggestion,
    suppliers,
  }
}

function suggestedAnswerKey(determination: Determination, within: boolean | null): string | null {
  if (within === null) return null
  return (
    determination.answers.find((a) => a.satisfies === within && a.requires !== 'reason')?.key ??
    null
  )
}

async function suggestionFor(
  db: DbOrTx,
  applicationId: string,
  determination: Determination,
  signal: AbortSignal,
): Promise<DeterminationView['suggestion']> {
  const proximity = proximityDetermination()
  if (proximity?.determination.key !== determination.key) return null
  const text = suggestionText(
    await suggestProximity(db, applicationId, new Date(), signal),
    proximity.rule.distanceFt,
  )
  return {
    text: text.suggestion,
    distanceText: text.distance,
    answer: suggestedAnswerKey(determination, text.within),
  }
}

function namedDeterminations(
  stage: NoticeRequirementRule['stage'],
  classification: ProceedingClassification | undefined,
): Determination[] {
  if (classification === undefined) return []
  const regionalKey = regionalImpactDetermination()?.key
  const keys = noticeRequirementRules(classification)
    .filter((rule) => rule.stage === stage)
    .flatMap((rule) => (rule.onlyWhen === undefined ? [] : [rule.onlyWhen]))
    .filter((key) => key !== regionalKey)
  return packDeterminations().filter((d, i, all) => keys.includes(d.key) && all.indexOf(d) === i)
}

export async function determinationViews(
  db: DbOrTx,
  applicationId: string,
  stage: NoticeRequirementRule['stage'],
  classification: ProceedingClassification | undefined,
  signal: AbortSignal,
): Promise<DeterminationView[]> {
  const named = namedDeterminations(stage, classification)
  if (named.length === 0) return []
  const contacts = await getRegionalContacts(db, signal)
  const views: DeterminationView[] = []
  for (const determination of named) {
    const row = await answerOf(db, applicationId, determination)
    const suppliers = determination.answers.some((a) => a.requires === 'supplier')
      ? contacts.waterSuppliers.map((s) => ({ key: s.key, name: s.name }))
      : []
    views.push(
      viewOf(
        determination,
        row,
        await suggestionFor(db, applicationId, determination, signal),
        suppliers,
      ),
    )
  }
  return views
}

export async function loadDeterminationPanel(
  db: DbOrTx,
  applicationId: string,
  classification: ProceedingClassification | undefined,
  signal: AbortSignal,
): Promise<{ regional: BoardPanelData['regional']; determinations: DeterminationView[] }> {
  return {
    regional: await loadRegional(db, applicationId, signal),
    determinations: await determinationViews(
      db,
      applicationId,
      'before_hearing',
      classification,
      signal,
    ),
  }
}
