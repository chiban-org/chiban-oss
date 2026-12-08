import { and, asc, gt, inArray, isNull, lte, or } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { appeals, enforcementAppeals, perilCertifications, restrainingOrders } from '@/db/schema'
import { appealStatusOf } from '@/features/appeals/appealStatus'
import { pinnedLifecycle } from '@/features/lifecycle/pinnedLifecycle'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { functionBoardAbbrev } from '@/features/packs/vocabulary'
import { formatCivilDate } from '@/lib/formatDate'
import { lowerFirst } from '@/lib/words'
import type { CivilDate } from '@/types/civilDate'

export interface StayState {
  stayed: boolean
  reason: 'appeal_pending' | 'restraining_order' | null
  appealId: string | null
  citation?: string
  body?: string
}

interface AppealElsewhere {
  citation?: string
  body?: string
}

export const NOT_STAYED: StayState = { stayed: false, reason: null, appealId: null }

function stayRule(pack: Pack = loadPack()) {
  const rule = pack.rules.find(
    (r) => r.kind === 'effect' && r.effect === 'stay_enforcement_on_appeal',
  )
  return rule ?? null
}

export function stayRuleActive(pack: Pack = loadPack()): boolean {
  return stayRule(pack) !== null
}

async function openOn<T extends { appealId: string | null; resolvedOn: string | null }>(
  db: DbOrTx,
  filed: readonly T[],
  today: CivilDate,
): Promise<T[]> {
  const open: T[] = []
  for (const appeal of filed) {
    const resolvedOn =
      appeal.resolvedOn ??
      (appeal.appealId === null ? null : (await appealStatusOf(db, appeal.appealId)).resolvedOn)
    if (resolvedOn === null || resolvedOn > today) open.push(appeal)
  }
  return open
}

export function routeBody(routeKey: string | null): string | undefined {
  return activePack().appealRoutes.find((r) => r.key === routeKey)?.body
}

async function appealStayCitations(
  db: DbOrTx,
  appealIds: readonly (string | null)[],
  ruleCitation: string,
): Promise<Map<string, AppealElsewhere>> {
  const ids = appealIds.filter((id): id is string => id !== null)
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({
      id: appeals.id,
      key: appeals.lifecycleKey,
      version: appeals.lifecycleVersion,
      routeKey: appeals.routeKey,
    })
    .from(appeals)
    .where(inArray(appeals.id, ids))
  const cited = new Map<string, AppealElsewhere>()
  for (const row of rows) {
    if (row.key === null || row.version === null) continue
    const annul = pinnedLifecycle(loadPack(), row.key, row.version).transitions.find(
      (t) => t.purpose === 'overturn',
    )
    const label = annul?.citation?.label
    const body = routeBody(row.routeKey)
    const citation = label === undefined || label === ruleCitation ? undefined : label
    if (citation === undefined && body === undefined) continue
    cited.set(row.id, {
      ...(citation === undefined ? {} : { citation }),
      ...(body === undefined ? {} : { body }),
    })
  }
  return cited
}

export async function staysFor(
  db: DbOrTx,
  caseIds: readonly string[],
  today: CivilDate,
  signal: AbortSignal,
): Promise<Map<string, StayState>> {
  signal.throwIfAborted()
  const states = new Map<string, StayState>(caseIds.map((id) => [id, NOT_STAYED]))
  if (stayRule() === null || caseIds.length === 0) return states
  const filed = await db
    .select({
      id: enforcementAppeals.id,
      caseId: enforcementAppeals.caseId,
      appealId: enforcementAppeals.appealId,
      resolvedOn: enforcementAppeals.resolvedOn,
    })
    .from(enforcementAppeals)
    .where(
      and(inArray(enforcementAppeals.caseId, [...caseIds]), lte(enforcementAppeals.filedOn, today)),
    )
    .orderBy(asc(enforcementAppeals.filedOn))
  const open = await openOn(db, filed, today)
  if (open.length === 0) return states
  const appealIds = open.map((a) => a.id)
  const [certified, restrained] = await Promise.all([
    db
      .select({ appealId: perilCertifications.appealId })
      .from(perilCertifications)
      .where(
        and(
          inArray(perilCertifications.appealId, appealIds),
          lte(perilCertifications.certifiedOn, today),
        ),
      ),
    db
      .select({ appealId: restrainingOrders.appealId })
      .from(restrainingOrders)
      .where(
        and(
          inArray(restrainingOrders.appealId, appealIds),
          lte(restrainingOrders.issuedOn, today),
          or(isNull(restrainingOrders.dissolvedOn), gt(restrainingOrders.dissolvedOn, today)),
        ),
      ),
  ])
  const certifiedIds = new Set(certified.map((c) => c.appealId))
  const restrainedIds = new Set(restrained.map((r) => r.appealId))
  const cited = await appealStayCitations(
    db,
    open.map((a) => a.appealId),
    stayRule()?.citation.label ?? '',
  )
  for (const appeal of open) {
    if (states.get(appeal.caseId)?.stayed === true) continue
    const elsewhere = appeal.appealId === null ? undefined : cited.get(appeal.appealId)
    const stayed = { stayed: true, appealId: appeal.id, ...elsewhere }
    if (!certifiedIds.has(appeal.id)) {
      states.set(appeal.caseId, { ...stayed, reason: 'appeal_pending' })
    } else if (restrainedIds.has(appeal.id)) {
      states.set(appeal.caseId, { ...stayed, reason: 'restraining_order' })
    }
  }
  return states
}

export async function stayFor(
  db: DbOrTx,
  caseId: string,
  today: CivilDate,
  signal: AbortSignal,
): Promise<StayState> {
  return (await staysFor(db, [caseId], today, signal)).get(caseId) ?? NOT_STAYED
}

export function stayBanner(
  stay: StayState,
  appealFiledOn: CivilDate | null,
  certifiedOn: CivilDate | null,
): string | null {
  const own = stay.citation ?? stayRule()?.citation.label ?? null
  const cite = own === null ? '' : ` (${own})`
  if (stay.reason === 'appeal_pending' && appealFiledOn !== null) {
    const board = ` to the ${stay.body === undefined ? functionBoardAbbrev('appeals') : lowerFirst(stay.body)}`
    return `Enforcement stayed by appeal${board} filed ${formatCivilDate(appealFiledOn)}${cite}.`
  }
  if (stay.reason === 'restraining_order') {
    return `Enforcement stayed by a restraining order issued in the appeal${cite}.`
  }
  if (certifiedOn !== null) {
    return `Not stayed: the officer certified imminent peril on ${formatCivilDate(certifiedOn)}. Only a restraining order from the ${functionBoardAbbrev('appeals')} or the superior court stops these proceedings.`
  }
  return null
}
