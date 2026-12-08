import { inArray } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { documents } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { consentDocumentIds, consentProblem } from '@/features/lifecycle/clocks/extensionConsent'
import { extensionKindOf } from '@/features/lifecycle/clocks/extensionKinds'
import { caseDocumentRecord } from '@/features/lifecycle/store/caseRow'
import { loadPack } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import {
  EXTEND_EFFECTS,
  type ExtensionKind,
} from '@/features/packs/schema/vocabulary/clockExtensions'
import type { VocabularyMove, VocabularyProblem } from '../types'

function kindsOfMove(transition: LifecycleTransition): ExtensionKind[] {
  const rules = loadPack().rules
  return (transition.effects ?? [])
    .filter((e) => EXTEND_EFFECTS.includes(e.type))
    .flatMap((e) => {
      const named = e.type === 'extend_clock' ? [e.clock as string] : (e.clocks as string[])
      return named.flatMap((key) => {
        const rule = rules.filter((r) => r.key === key).sort((a, b) => b.version - a.version)[0]
        const kind = rule?.kind === 'clock' ? extensionKindOf(rule, e.kind as string) : null
        return kind?.consents === undefined ? [] : [kind]
      })
    })
}

async function recordOf(db: DbOrTx, ref: CaseRef) {
  return ref.kind === 'application'
    ? { kind: 'application', id: ref.id }
    : await caseDocumentRecord(db, ref)
}

async function onCase(db: DbOrTx, ref: CaseRef, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true
  const record = await recordOf(db, ref)
  if (record === null) return false
  const rows = await db
    .select({ recordKind: documents.recordKind, recordId: documents.recordId })
    .from(documents)
    .where(inArray(documents.id, [...ids]))
  const mine = rows.filter((r) => r.recordKind === record.kind && r.recordId === record.id)
  return mine.length === new Set(ids).size
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function consentMoveProblems(
  db: DbOrTx,
  move: VocabularyMove,
): Promise<VocabularyProblem[]> {
  const payload = move.payload
  if (payload === null) return []
  for (const kind of kindsOfMove(move.transition)) {
    if (consentProblem(kind, payload) !== null) {
      return [{ code: 'consent_missing', as: 'payload_invalid' }]
    }
    const ids = consentDocumentIds(kind, payload)
    if (!ids.every((id) => UUID.test(id)) || !(await onCase(db, move.case, ids))) {
      return [{ code: 'consent_not_on_case', as: 'payload_invalid' }]
    }
  }
  return []
}
