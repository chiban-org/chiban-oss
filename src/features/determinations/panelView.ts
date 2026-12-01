import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { regionalImpactParties } from '@/db/schema'
import { suggestDesProximity } from '@/features/boards/des500'
import { desText, suggestionText } from '@/features/boards/desPanelText'
import type { BoardPanelData } from '@/features/boards/panelData'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { answerOf } from '@/features/determinations/answers'
import {
  proximityDetermination,
  regionalImpactDetermination,
} from '@/features/determinations/declared'
import { loadPack } from '@/features/packs/loadPack'
import { packRoles } from '@/features/packs/roles'
import type { ProceedingClassification } from '@/features/packs/schema'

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

function namedByBeforeHearingRequirement(
  classification: ProceedingClassification | undefined,
  determinationKey: string,
): boolean {
  const rules = loadPack().rules
  return (
    classification?.noticeRequirementKeys.some((key) => {
      const rule = rules.find((r) => r.key === key)
      return (
        rule?.kind === 'notice_requirement' &&
        rule.stage === 'before_hearing' &&
        rule.onlyWhen === determinationKey
      )
    }) === true
  )
}

async function loadDes(
  db: DbOrTx,
  applicationId: string,
  classification: ProceedingClassification | undefined,
  signal: AbortSignal,
): Promise<BoardPanelData['des']> {
  const proximity = proximityDetermination()
  const answer = await answerOf(db, applicationId, proximity?.determination ?? null)
  const applies =
    proximity !== null &&
    namedByBeforeHearingRequirement(classification, proximity.determination.key)
  const suggested = applies
    ? await suggestDesProximity(db, applicationId, new Date(), signal)
    : { state: 'unknown' as const }
  const text = suggestionText(suggested, proximity?.rule.distanceFt ?? 0)
  return {
    applies,
    suggestion: text.suggestion,
    distanceText: text.distance,
    suggestedDetermination: text.determination,
    determinationText: answer === null ? null : desText(answer.answer),
  }
}

export async function loadDeterminationPanel(
  db: DbOrTx,
  applicationId: string,
  classification: ProceedingClassification | undefined,
  signal: AbortSignal,
): Promise<{ regional: BoardPanelData['regional']; des: BoardPanelData['des'] }> {
  return {
    regional: await loadRegional(db, applicationId, signal),
    des: await loadDes(db, applicationId, classification, signal),
  }
}
