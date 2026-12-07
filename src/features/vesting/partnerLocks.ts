import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { vestingRecords } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linksOf } from '@/features/lifecycle/links/caseLinks'
import { lockCasesInIdOrder } from '@/features/lifecycle/links/prerequisite'
import { declaredVestingKinds } from './active'
import { parcelOf } from './records'

const keyOf = (ref: CaseRef) => `${ref.kind}:${ref.id}`

function reachingLinkKinds() {
  const kinds = declaredVestingKinds()
  return {
    fixing: new Set(
      kinds.flatMap((k) => k.fixedBy.flatMap((f) => (f.on === 'case' ? [] : [f.on.link]))),
    ),
    copying: new Set(
      kinds.flatMap((k) =>
        k.endedBy !== undefined && k.passesBy !== undefined ? [k.passesBy] : [],
      ),
    ),
  }
}

type LinkRow = Awaited<ReturnType<typeof linksOf>>[number]

interface Reach {
  other: CaseRef
  follow: boolean
}

function reachOf(link: LinkRow, at: CaseRef, isMover: boolean): Reach | null {
  if (link.endedOn !== null) return null
  const { fixing, copying } = reachingLinkKinds()
  const outward = link.fromKind === at.kind && link.fromId === at.id
  const other = outward
    ? { kind: link.toKind, id: link.toId }
    : { kind: link.fromKind, id: link.fromId }
  const follow = outward && copying.has(link.linkKind)
  return follow || (isMover && fixing.has(link.linkKind)) ? { other, follow } : null
}

async function linkedPartners(tx: Tx, ref: CaseRef): Promise<CaseRef[]> {
  const { fixing, copying } = reachingLinkKinds()
  if (fixing.size === 0 && copying.size === 0) return []
  const found = new Map<string, CaseRef>([[keyOf(ref), ref]])
  const queue: CaseRef[] = [ref]
  for (let at = queue.shift(); at !== undefined; at = queue.shift()) {
    const reaches = (await linksOf(tx, at)).map((l) => reachOf(l, at, at === ref))
    for (const reach of reaches) {
      if (reach === null || found.has(keyOf(reach.other))) continue
      found.set(keyOf(reach.other), reach.other)
      if (reach.follow) queue.push(reach.other)
    }
  }
  found.delete(keyOf(ref))
  return [...found.values()]
}

export async function lockVestingPartners(tx: Tx, ref: CaseRef): Promise<void> {
  const partners = await linkedPartners(tx, ref)
  if (partners.length > 0) await lockCasesInIdOrder(tx, [ref, ...partners])
}

async function landPartners(tx: Tx, ref: CaseRef): Promise<CaseRef[]> {
  const landKinds = declaredVestingKinds()
    .filter((k) => k.runsWithLand === true && k.passesBy !== undefined)
    .map((k) => k.key)
  if (landKinds.length === 0) return []
  const parcelId = await parcelOf(tx, ref)
  if (parcelId === null) return []
  const originals = await tx
    .selectDistinct({ caseKind: vestingRecords.caseKind, caseId: vestingRecords.caseId })
    .from(vestingRecords)
    .where(
      and(
        eq(vestingRecords.parcelId, parcelId),
        inArray(vestingRecords.vestingKind, landKinds),
        isNull(vestingRecords.sourceLinkId),
        isNull(vestingRecords.endedOn),
        ne(vestingRecords.caseId, ref.id),
      ),
    )
  return originals.map((r) => ({ kind: r.caseKind, id: r.caseId }))
}

export async function lockFilingPartners(tx: Tx, ref: CaseRef): Promise<void> {
  const partners = [...(await landPartners(tx, ref)), ...(await linkedPartners(tx, ref))]
  if (partners.length === 0) return
  const distinct = new Map(partners.map((p) => [keyOf(p), p]))
  await lockCasesInIdOrder(tx, [ref, ...distinct.values()])
}
