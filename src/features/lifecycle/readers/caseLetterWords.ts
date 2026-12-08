import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { clocks } from '@/db/schema'
import { dueOf, dueText } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { clockLetterLine } from '@/features/lifecycle/clockAnchor'
import {
  type LiveMoves,
  liveMovesOf,
  transitionOf,
} from '@/features/lifecycle/readers/outcomeMoves'
import { fillMoveText, outcomeText } from '@/features/lifecycle/readers/publicText'
import type { CaseTransitionRow } from '@/features/lifecycle/store/transitions'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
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
  currentDue: CivilDate | null
}

async function letterClocks(db: DbOrTx, applicationId: string): Promise<LetterClock[]> {
  const pack = loadPack()
  const rows = await db
    .select()
    .from(clocks)
    .where(clocksOfApplication(applicationId))
    .orderBy(asc(clocks.createdAt))
  const order = pack.rules.map((r) => r.key)
  return rows
    .flatMap((row) => {
      const rule = ruleByKey(pack, row.ruleKey, row.ruleVersion)
      return rule.kind === 'clock' && rule.letterText !== undefined
        ? [{ rule, status: row.status, currentDue: dueOf(row) }]
        : []
    })
    .sort((a, b) => order.indexOf(a.rule.key) - order.indexOf(b.rule.key))
}

function moveLines(
  live: LiveMoves,
  matches: (row: CaseTransitionRow, transition: LifecycleTransition) => boolean,
): { text: string; on: CivilDate }[] {
  return live.rows.flatMap((row) => {
    const transition = transitionOf(live, row)
    const text = outcomeText(transition?.letterText, row.outcome)
    if (transition === undefined || text === null || !matches(row, transition)) return []
    return [
      {
        text: fillMoveText(text, transition, row.effectiveOn as CivilDate),
        on: row.effectiveOn as CivilDate,
      },
    ]
  })
}

function emittedKeys(transition: LifecycleTransition, outcome: string | null): string[] {
  const byOutcome = new Map(Object.entries(transition.outcomeEmits ?? {}))
  const chosen = outcome === null ? [] : (byOutcome.get(outcome) ?? [])
  return [...(transition.emits ?? []), ...chosen]
}

function recommendationLineOf(live: LiveMoves, startEvents: ReadonlySet<string>): string {
  const emitting = live.rows.filter((row) => {
    const transition = transitionOf(live, row)
    return (
      transition !== undefined &&
      emittedKeys(transition, row.outcome).some((e) => startEvents.has(e))
    )
  })
  const keys = new Set(emitting.map((r) => r.transitionKey))
  return moveLines(live, (row) => keys.has(row.transitionKey)).at(-1)?.text ?? ''
}

function requestLineOf(live: LiveMoves): string | null {
  const isRequest = (_row: CaseTransitionRow, transition: LifecycleTransition) =>
    transition.action.type === 'review_request'
  return moveLines(live, isRequest).at(-1)?.text ?? null
}

function clockLine(clock: LetterClock): string | null {
  const which = clock.status === 'lapsed' ? 'lapsed' : 'open'
  const live = clock.status === 'running' || clock.status === 'overdue' || clock.status === 'lapsed'
  return live ? clockLetterLine(clock.rule, which, dueText(clock, formatCivilDate)) : null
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
