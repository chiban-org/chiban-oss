import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { clocks } from '@/db/schema'
import { clockLetterLine } from '@/features/lifecycle/clockAnchor'
import {
  type LiveMoves,
  liveMovesOf,
  transitionOf,
} from '@/features/lifecycle/readers/outcomeMoves'
import { fillMoveText, outcomeText } from '@/features/lifecycle/readers/publicText'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { ClockRule } from '@/features/packs/schema/rules'
import { formatCivilDate } from '@/lib/formatDate'
import type { CivilDate } from '@/types/civilDate'

export interface CaseLetterWords {
  recommendationLine: string
  legislativeLine: string
}

interface LetterClock {
  rule: ClockRule
  status: string
  currentDue: CivilDate
}

async function letterClocks(db: DbOrTx, applicationId: string): Promise<LetterClock[]> {
  const pack = loadPack()
  const rows = await db
    .select()
    .from(clocks)
    .where(eq(clocks.applicationId, applicationId))
    .orderBy(asc(clocks.createdAt))
  const order = pack.rules.map((r) => r.key)
  return rows
    .flatMap((row) => {
      const rule = ruleByKey(pack, row.ruleKey, row.ruleVersion)
      return rule.kind === 'clock' && rule.letterText !== undefined
        ? [{ rule, status: row.status, currentDue: row.currentDue as CivilDate }]
        : []
    })
    .sort((a, b) => order.indexOf(a.rule.key) - order.indexOf(b.rule.key))
}

function moveLines(
  live: LiveMoves,
  matches: (key: string) => boolean,
): { text: string; on: CivilDate }[] {
  return live.rows.flatMap((row) => {
    const transition = transitionOf(live.lifecycle, row.transitionKey)
    const text = outcomeText(transition?.letterText, row.outcome)
    if (transition === undefined || text === null || !matches(row.transitionKey)) return []
    return [
      {
        text: fillMoveText(text, transition, row.effectiveOn as CivilDate),
        on: row.effectiveOn as CivilDate,
      },
    ]
  })
}

function emittedKeys(live: LiveMoves, transitionKey: string, outcome: string | null): string[] {
  const transition = transitionOf(live.lifecycle, transitionKey)
  const byOutcome = new Map(Object.entries(transition?.outcomeEmits ?? {}))
  const chosen = outcome === null ? [] : (byOutcome.get(outcome) ?? [])
  return [...(transition?.emits ?? []), ...chosen]
}

function recommendationLineOf(live: LiveMoves, startEvents: ReadonlySet<string>): string {
  const emitting = live.rows.filter((row) =>
    emittedKeys(live, row.transitionKey, row.outcome).some((e) => startEvents.has(e)),
  )
  const keys = new Set(emitting.map((r) => r.transitionKey))
  return moveLines(live, (key) => keys.has(key)).at(-1)?.text ?? ''
}

function requestLineOf(live: LiveMoves): string | null {
  const requests = new Set(
    live.lifecycle.transitions.filter((t) => t.action.type === 'review_request').map((t) => t.key),
  )
  return moveLines(live, (key) => requests.has(key)).at(-1)?.text ?? null
}

function clockLine(clock: LetterClock): string | null {
  const which = clock.status === 'lapsed' ? 'lapsed' : 'open'
  const live = clock.status === 'running' || clock.status === 'overdue' || clock.status === 'lapsed'
  return live ? clockLetterLine(clock.rule, which, formatCivilDate(clock.currentDue)) : null
}

export async function caseLetterWords(db: DbOrTx, applicationId: string): Promise<CaseLetterWords> {
  const live = await liveMovesOf(db, { kind: 'application', id: applicationId })
  if (live === null) return { recommendationLine: '', legislativeLine: '' }
  const letterOf = await letterClocks(db, applicationId)
  const startEvents = new Set(letterOf.map((c) => c.rule.startEvent))
  const request = requestLineOf(live)
  const lines = [request, ...letterOf.map(clockLine)].filter((line) => line !== null)
  return {
    recommendationLine: recommendationLineOf(live, startEvents),
    legislativeLine: lines.join(' '),
  }
}
