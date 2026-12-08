import { and, eq, inArray, isNotNull, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appealNodes, appeals, clocks } from '@/db/schema'
import { dueOf } from '@/features/clocks/clockDue'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { challengeNodeOf } from './challengeNodes'

export interface Finality {
  final: boolean
  finalOn: CivilDate | null
  appealPeriodEndsOn: CivilDate | null
  open: OpenChallenge[]
}

export interface OpenChallenge {
  nodeId: string | null
  kind: string
  due: CivilDate | null
  appealId: string | null
}

const UNDECIDED_CATEGORIES: readonly StateCategory[] = ['intake', 'open']

const DECISION_KINDS = [
  'appeals_decision',
  'planning_decision',
  'legislative_decision',
  'administrative_decision',
  'rehearing_outcome',
]
const FINAL_DECISION_KINDS = ['appeals_decision', 'planning_decision', 'legislative_decision']
const APPROVING = ['approved', 'approved_with_conditions']

async function windowClocks(db: DbOrTx, applicationId: string) {
  const rows = await db
    .select()
    .from(clocks)
    .where(
      and(
        clocksOfApplication(applicationId),
        inArray(clocks.status, ['running', 'overdue', 'met', 'lapsed']),
      ),
    )
  const pack = loadPack()
  return rows.filter((c) => {
    const rule = ruleByKey(pack, c.ruleKey, c.ruleVersion)
    return rule.kind === 'clock' && rule.clockType === 'filing_window'
  })
}

async function openAppealCases(db: DbOrTx, applicationId: string): Promise<OpenChallenge[]> {
  const heardHere = db
    .select({ id: appealNodes.appealId })
    .from(appealNodes)
    .where(and(eq(appealNodes.applicationId, applicationId), isNotNull(appealNodes.appealId)))
  const rows = await db
    .select({ id: appeals.id })
    .from(appeals)
    .where(
      and(
        isNotNull(appeals.lifecycleKey),
        inArray(appeals.stateCategory, [...UNDECIDED_CATEGORIES]),
        or(eq(appeals.applicationId, applicationId), inArray(appeals.id, heardHere)),
      ),
    )
  const open: OpenChallenge[] = []
  for (const row of rows) {
    const node = await challengeNodeOf(db, row.id)
    open.push({
      nodeId: node?.id ?? null,
      kind: node?.kind ?? 'appeal',
      due: null,
      appealId: row.id,
    })
  }
  return open
}

export async function finality(
  db: DbOrTx,
  applicationId: string,
  today: CivilDate,
  signal: AbortSignal,
): Promise<Finality> {
  signal.throwIfAborted()
  const nodes = await db
    .select()
    .from(appealNodes)
    .where(eq(appealNodes.applicationId, applicationId))
  const cases = await openAppealCases(db, applicationId)
  const windows = await windowClocks(db, applicationId)
  const pending: OpenChallenge[] = [
    ...nodes
      .filter(
        (n) =>
          n.appealId === null &&
          !DECISION_KINDS.includes(n.kind) &&
          (n.status === 'open' || n.status === 'stayed'),
      )
      .map((n) => ({ nodeId: n.id, kind: n.kind, due: null, appealId: null })),
    ...cases,
  ]
  const running = windows.filter(
    (c) =>
      (c.status === 'running' || c.status === 'overdue') &&
      (c.currentDue === null || compareCivil(c.currentDue as CivilDate, today) >= 0),
  )
  const ends = windows
    .flatMap((c) => {
      const due = dueOf(c)
      return due === null ? [] : [due]
    })
    .sort((a, b) => compareCivil(a, b))
    .at(-1)
  const final = pending.length === 0 && running.length === 0
  const latest = nodes
    .filter((n) => FINAL_DECISION_KINDS.includes(n.kind) && n.supersededAt === null)
    .sort((a, b) => compareCivil(a.occurredOn as CivilDate, b.occurredOn as CivilDate))
    .at(-1)
  const approving =
    latest !== undefined && APPROVING.includes(latest.outcome ?? '') ? latest : undefined
  return {
    final,
    finalOn: final && approving !== undefined ? (approving.occurredOn as CivilDate) : null,
    appealPeriodEndsOn: ends ?? null,
    open: pending,
  }
}
