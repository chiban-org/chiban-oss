import { and, eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { caseEvents, caseLinks } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LinkKind, StatePack } from '@/features/packs/schema'
import type { TestDb } from '@/test/db'
import { XX_BYLAW_KEY, XX_BYLAW_NOTICED, XX_TOWN_CASE_PACK } from '@/test/packs/xx/townCase'
import {
  latestTownCase,
  postOpenTownCase,
  townCaseWorld,
  townMoved,
  tw,
} from '@/test/townCaseWorld'

const { openTownCaseAction } = await import('@/app/(staff)/staff/town-cases/actions')

const TOWN_TO_TOWN_KEY = 'xx.bylaw_town_reach'

const TOWN_TO_TOWN: LinkKind = {
  key: TOWN_TO_TOWN_KEY,
  label: 'Reached by a bylaw notice',
  shape: 'town',
  from: 'town_case',
  to: 'town_case',
  delivers: { events: [XX_BYLAW_NOTICED], to: { caseKinds: ['town_case'] } },
}

const PACK: StatePack = {
  ...XX_TOWN_CASE_PACK,
  manifest: {
    ...XX_TOWN_CASE_PACK.manifest,
    linkKinds: [...(XX_TOWN_CASE_PACK.manifest.linkKinds ?? []), TOWN_TO_TOWN],
  },
}

townCaseWorld()

beforeEach(() => {
  setActivePackForTest(PACK)
})

const db = (): TestDb['db'] => tw.handle.db

async function bylaw(): Promise<CaseRef> {
  expect(await postOpenTownCase(openTownCaseAction, XX_BYLAW_KEY, '2027-03-01')).toMatchObject({
    ok: true,
  })
  const { kind, id } = await latestTownCase()
  return { kind, id }
}

async function linkEnds(): Promise<string[][]> {
  const rows = await db()
    .select({ from: caseLinks.fromId, to: caseLinks.toId })
    .from(caseLinks)
    .where(eq(caseLinks.linkKind, TOWN_TO_TOWN_KEY))
  return rows.map((r) => [r.from, r.to]).sort()
}

async function noticesOf(ref: CaseRef): Promise<(string | null)[]> {
  const rows = await db()
    .select({ id: caseEvents.id, deliveredFrom: caseEvents.deliveredFrom })
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
        eq(caseEvents.eventKey, XX_BYLAW_NOTICED),
      ),
    )
  return rows.map((r) => r.deliveredFrom).sort()
}

async function ownNotice(ref: CaseRef): Promise<string> {
  const [row] = await db()
    .select({ id: caseEvents.id })
    .from(caseEvents)
    .where(
      and(
        eq(caseEvents.caseKind, ref.kind),
        eq(caseEvents.caseId, ref.id),
        eq(caseEvents.eventKey, XX_BYLAW_NOTICED),
        eq(caseEvents.source, 'transition'),
      ),
    )
  return row?.id ?? ''
}

describe('a town measure whose filter takes in town cases', () => {
  it('never links a town case to itself or hands it its own event', async () => {
    const first = await bylaw()
    const second = await bylaw()
    await townMoved(first, 'publish', '2027-04-01')
    expect(await linkEnds()).toEqual([[first.id, second.id]])
    expect(await noticesOf(first)).toEqual([null])
    expect(await noticesOf(second)).toEqual([await ownNotice(first)])
  })

  it('delivers an event around a cycle of town cases once, keyed on the original event', async () => {
    const first = await bylaw()
    const second = await bylaw()
    await townMoved(first, 'publish', '2027-04-01')
    await townMoved(second, 'publish', '2027-04-02')
    expect(await linkEnds()).toEqual(
      [
        [first.id, second.id],
        [second.id, first.id],
      ].sort(),
    )
    expect(await noticesOf(first)).toEqual([await ownNotice(second), null].sort())
    expect(await noticesOf(second)).toEqual([await ownNotice(first), null].sort())
  })
})
