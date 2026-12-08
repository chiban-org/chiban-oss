import type { ExtensionKind } from '@/features/packs/schema/vocabulary/clockExtensions'
import { type CivilDate, daysBetween } from '@/types/civilDate'

export const consentFieldKey = (party: string): string => `consent_document_${party}`

function documentOf(payload: Readonly<Record<string, unknown>>, party: string): string | null {
  const value = payload[consentFieldKey(party)]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

export function consentProblem(
  kind: ExtensionKind,
  payload: Readonly<Record<string, unknown>>,
): 'consent_missing' | null {
  const parties = kind.consents?.parties ?? []
  return parties.every((p) => documentOf(payload, p) !== null) ? null : 'consent_missing'
}

export function consentDocumentIds(
  kind: ExtensionKind,
  payload: Readonly<Record<string, unknown>>,
): string[] {
  return (kind.consents?.parties ?? []).flatMap((p) => {
    const id = documentOf(payload, p)
    return id === null ? [] : [id]
  })
}

export function revivable(kind: ExtensionKind, lapsedOn: CivilDate, moveOn: CivilDate): boolean {
  if (kind.revives === undefined) return false
  const since = daysBetween(lapsedOn, moveOn)
  return since >= 0 && since <= kind.revives.withinDays
}
