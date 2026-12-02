import { asc, eq, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { noticeItems, noticeProofSupersessions, noticeProofs, noticeSets } from '@/db/schema'
import { noticeCostSummary } from '@/features/abutters/noticeCosts'
import { proofState } from '@/features/notices/proofState'
import type { CivilDate } from '@/types/civilDate'

export type SignContinuity = 'not_required' | 'awaiting' | 'attested'

export type ItemState = 'proved_on_time' | 'proved_late' | 'proved_too_early' | 'missing'

export interface NoticeStatusItem {
  itemId: string
  requirementKey: string
  requirementVersion: number
  channel: string
  recipientName: string | null
  recipientAddress: string | null
  source: 'pack_rule' | 'town_setting'
  dueOn: CivilDate
  recommendedOn: CivilDate | null
  earliestOn: CivilDate | null
  proof: {
    proofId: string
    method: string
    reference: string | null
    effectiveOn: CivilDate
    documentId: string
    continuityAttestedOn: CivilDate | null
  } | null
  state: ItemState
  continuity: SignContinuity
}

function continuityOf(channel: string, attestedOn: string | null, proved: boolean): SignContinuity {
  if (channel !== 'on_property_sign' || !proved) return 'not_required'
  return attestedOn === null ? 'awaiting' : 'attested'
}

export interface NoticeStatus {
  items: NoticeStatusItem[]
  properlyNoticed: boolean
  noApplicableRequirements: boolean
  noticeCostsDueCents: number
}

type StatusRow = {
  item: typeof noticeItems.$inferSelect
  proof: typeof noticeProofs.$inferSelect | null
}

function stateOf({ item, proof }: StatusRow): ItemState {
  return proofState(
    proof === null ? null : (proof.effectiveOn as CivilDate),
    item.dueOn as CivilDate,
    item.earliestOn as CivilDate | null,
  )
}

function preferred(held: StatusRow, next: StatusRow): StatusRow {
  const heldOnTime = stateOf(held) === 'proved_on_time'
  if (heldOnTime !== (stateOf(next) === 'proved_on_time')) return heldOnTime ? held : next
  const heldAt = held.proof?.recordedAt.getTime() ?? 0
  return (next.proof?.recordedAt.getTime() ?? 0) > heldAt ? next : held
}

function oneRowPerItem(rows: readonly StatusRow[]): StatusRow[] {
  const shown = new Map<string, StatusRow>()
  for (const row of rows) {
    const held = shown.get(row.item.id)
    shown.set(row.item.id, held === undefined ? row : preferred(held, row))
  }
  return [...shown.values()]
}

export async function noticeStatus(
  db: DbOrTx,
  setId: string,
  signal: AbortSignal,
): Promise<NoticeStatus> {
  signal.throwIfAborted()
  const [own] = await db
    .select({
      applicationId: noticeSets.applicationId,
      inheritedFrom: noticeSets.inheritedFrom,
      noApplicableRequirements: noticeSets.noApplicableRequirements,
    })
    .from(noticeSets)
    .where(eq(noticeSets.id, setId))
  if (own?.inheritedFrom != null) return await noticeStatus(db, own.inheritedFrom, signal)
  const rows = await db
    .select({ item: noticeItems, proof: noticeProofs })
    .from(noticeItems)
    .leftJoin(
      noticeProofs,
      sql`${noticeProofs.itemId} = ${noticeItems.id} and ${noticeProofs.id} not in (select ${noticeProofSupersessions.proofId} from ${noticeProofSupersessions})`,
    )
    .where(eq(noticeItems.setId, setId))
    .orderBy(asc(noticeItems.requirementKey), asc(noticeItems.recipientName), asc(noticeItems.id))
  const items = oneRowPerItem(rows).map((row): NoticeStatusItem => {
    const { item, proof } = row
    const dueOn = item.dueOn as CivilDate
    const earliestOn = item.earliestOn as CivilDate | null
    const state = stateOf(row)
    return {
      itemId: item.id,
      requirementKey: item.requirementKey,
      requirementVersion: item.requirementVersion,
      channel: item.channel,
      recipientName: item.recipientName,
      recipientAddress: item.recipientAddress,
      source: item.source,
      dueOn,
      recommendedOn: item.recommendedOn as CivilDate | null,
      earliestOn,
      proof:
        proof === null
          ? null
          : {
              proofId: proof.id,
              method: proof.method,
              reference: proof.reference,
              effectiveOn: proof.effectiveOn as CivilDate,
              documentId: proof.documentId,
              continuityAttestedOn: proof.continuityAttestedOn as CivilDate | null,
            },
      state,
      continuity: continuityOf(item.channel, proof?.continuityAttestedOn ?? null, proof !== null),
    }
  })
  const costs =
    own?.applicationId == null
      ? 0
      : (await noticeCostSummary(db, own.applicationId, signal)).dueCents
  return {
    items,
    properlyNoticed:
      (items.length > 0 || own?.noApplicableRequirements === true) &&
      items.every((i) => i.state === 'proved_on_time'),
    noApplicableRequirements: own?.noApplicableRequirements === true,
    noticeCostsDueCents: costs,
  }
}
