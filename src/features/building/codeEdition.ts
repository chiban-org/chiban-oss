import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { codeEditionRecords } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { loadApplicationContext } from '@/features/applications/context'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { mayActOnApplication } from '@/features/authz/classificationScope'
import { amendmentsInForce } from '@/features/config/bindings'
import { loadPack } from '@/features/packs/loadPack'
import type { CodeEditionEntry } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface ResolvedEdition {
  editionKey: string
  label: string
  status: CodeEditionEntry['status']
  elected: boolean
}

export type EditionError = 'no_edition_for_date' | 'election_not_allowed'

function summarize(entry: CodeEditionEntry, elected: boolean): ResolvedEdition {
  return { editionKey: entry.key, label: entry.label, status: entry.status, elected }
}

function governsClassification(entry: CodeEditionEntry, classification: string | undefined) {
  return (
    classification === undefined ||
    entry.classifications === undefined ||
    entry.classifications.includes(classification)
  )
}

export function resolveCodeEdition(
  table: CodeEditionEntry[],
  receiptDate: CivilDate,
  election?: string,
  classification?: string,
): Result<ResolvedEdition, EditionError> {
  const governing = [...table]
    .filter((e) => e.effectiveFrom <= receiptDate && governsClassification(e, classification))
    .sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0]
  if (governing === undefined) return err('no_edition_for_date')
  if (election === undefined || election === governing.key) return ok(summarize(governing, false))
  const window = governing.electionWindow
  const elected = table.find((e) => e.key === election)
  if (window === null || elected === undefined) return err('election_not_allowed')
  if (receiptDate > window.until || !window.mayElect.includes(election)) {
    return err('election_not_allowed')
  }
  return ok(summarize(elected, true))
}

export function editionsInForce(table: CodeEditionEntry[], date: CivilDate): ResolvedEdition[] {
  const scopes = [...new Set(table.flatMap((e) => e.classifications ?? []))]
  const resolved = (scopes.length === 0 ? [undefined] : scopes).flatMap((scope) => {
    const edition = resolveCodeEdition(table, date, undefined, scope)
    return edition.ok ? [edition.value] : []
  })
  return resolved.filter((e, i) => resolved.findIndex((r) => r.editionKey === e.editionKey) === i)
}

export async function recordCodeEdition(
  db: Db,
  actor: Actor,
  input: { applicationId: string; election?: string },
  signal: AbortSignal,
): Promise<
  Result<{ editionKey: string }, 'forbidden' | 'not_found' | 'not_submitted' | EditionError>
> {
  signal.throwIfAborted()
  if (!(await mayActOnApplication(db, actor, 'permit.issue', input.applicationId, signal))) {
    return err('forbidden')
  }
  const app = await loadApplicationContext(db, input.applicationId, signal)
  if (app === null) return err('not_found')
  if (app.receivedDate === null) return err('not_submitted')
  const resolved = resolveCodeEdition(
    loadPack().codeEditions,
    app.receivedDate,
    input.election,
    app.typeBody.classification,
  )
  if (!resolved.ok) return err(resolved.error)
  return await transactionResult(db, async (tx) => {
    const amendments = await amendmentsInForce(tx, app.receivedDate as CivilDate, signal)
    const values = {
      applicationId: app.id,
      receiptDate: app.receivedDate as CivilDate,
      completedDate: app.completedDate,
      classification: app.facts.classification,
      dwellingUnits: app.facts.dwellingUnits,
      editionKey: resolved.value.editionKey,
      editionLabel: resolved.value.label,
      editionStatus: resolved.value.status,
      applicantElection: resolved.value.elected ? resolved.value.editionKey : null,
      localAmendmentsInForce: amendments.map((a) => ({
        key: a.key,
        title: a.title,
        codeSection: a.codeSection,
        ...(a.stateText === undefined ? {} : { stateText: a.stateText }),
        ...(a.townText === undefined ? {} : { townText: a.townText }),
      })),
      recordedBy: actor.userId,
      recordedAt: new Date(),
    }
    await tx
      .insert(codeEditionRecords)
      .values(values)
      .onConflictDoUpdate({ target: codeEditionRecords.applicationId, set: values })
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'building.code_edition.record',
        entityType: 'application',
        entityId: app.id,
        after: { editionKey: resolved.value.editionKey, elected: resolved.value.elected },
      },
      signal,
    )
    return ok({ editionKey: resolved.value.editionKey })
  })
}

export async function getCodeEditionRecord(db: Db, applicationId: string) {
  const [row] = await db
    .select()
    .from(codeEditionRecords)
    .where(eq(codeEditionRecords.applicationId, applicationId))
  return row ?? null
}

export interface EditionDescription {
  label: string
  status: CodeEditionEntry['status']
  components: string[]
  enforcementFrom: CivilDate | null
  amendmentPackagesInForce: string[]
  citation: CodeEditionEntry['citation']
}

export function componentsNotInLabel(description: EditionDescription): string[] {
  return description.components.filter((c) => !description.label.includes(c))
}

export function describeCodeEdition(
  entry: CodeEditionEntry,
  receiptDate: CivilDate,
): EditionDescription {
  return {
    label: entry.label,
    status: entry.status,
    components: entry.components.map((c) => `${c.code} ${c.edition}`),
    enforcementFrom: entry.enforcementFrom,
    amendmentPackagesInForce: entry.amendmentPackages
      .filter((p) => p.effectiveFrom <= receiptDate)
      .map((p) => p.label),
    citation: entry.citation,
  }
}
