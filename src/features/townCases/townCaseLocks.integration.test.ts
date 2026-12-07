import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import type { TestDb } from '@/test/db'
import { blockedOrSettled, heldBeforeCommit, holdOpen } from '@/test/lockWait'
import { XX_CURATIVE_KEY, XX_CURATIVE_MORATORIUM } from '@/test/packs/xx/townCase'
import {
  activeHoldKinds,
  draftSubdivision,
  fileSubdivision,
  holdRows,
  latestTownCase,
  postOpenTownCase,
  rowIsFree,
  submitDraft,
  townCaseWorld,
  townMove,
  tw,
} from '@/test/townCaseWorld'

const { openTownCaseAction } = await import('@/app/(staff)/staff/town-cases/actions')

townCaseWorld()

const db = (): TestDb['db'] => tw.handle.db

async function curative(): Promise<CaseRef> {
  expect(await postOpenTownCase(openTownCaseAction, XX_CURATIVE_KEY, '2027-03-25')).toMatchObject({
    ok: true,
  })
  return await latestTownCase()
}

async function twoSubdivisions(): Promise<[string, string]> {
  const ids = [await fileSubdivision('2027-03-02'), await fileSubdivision('2027-03-03')]
  ids.sort()
  return [ids[0] ?? '', ids[1] ?? '']
}

async function counterIsFree(): Promise<boolean> {
  try {
    await db().transaction((tx) =>
      tx.execute(
        sql`select prefix from application_number_counters where prefix = 'TC' for update nowait`,
      ),
    )
    return true
  } catch {
    return false
  }
}

describe('the declaration that holds the cases a town case reaches', () => {
  it('waits for an office closure edit before it locks the held cases', async () => {
    const [first, second] = await twoSubdivisions()
    const town = await curative()
    const closure = await holdOpen(db(), (tx) => lockClosuresExclusive(tx))
    const running = townMove(town, 'declare_invalidity', '2027-04-01')
    const waited = await blockedOrSettled(db(), running)
    const free = [await rowIsFree('applications', first), await rowIsFree('applications', second)]
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: [true, true] })
  })

  it('locks the held cases in id order', async () => {
    const [first, second] = await twoSubdivisions()
    const town = await curative()
    const other = await holdOpen(db(), (tx) =>
      tx.execute(sql`select id from applications where id = ${second} for update`),
    )
    const running = townMove(town, 'declare_invalidity', '2027-04-01')
    const waited = await blockedOrSettled(db(), running)
    const firstFree = await rowIsFree('applications', first)
    await other.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, firstFree }).toEqual({ waited: 'blocked', firstFree: false })
    expect([await activeHoldKinds(first), await activeHoldKinds(second)]).toEqual([
      [XX_CURATIVE_MORATORIUM],
      [XX_CURATIVE_MORATORIUM],
    ])
  })

  it('holds a case filed while the declaration is being recorded, once it commits', async () => {
    const town = await curative()
    const gate = heldBeforeCommit(db())
    const declaring = townMove(town, 'declare_invalidity', '2027-04-01', gate.db)
    await gate.written
    const filing = fileSubdivision('2027-04-02')
    const waited = await blockedOrSettled(db(), filing)
    gate.commit()
    expect(await declaring).toMatchObject({ ok: true })
    expect(waited).toBe('blocked')
    expect(await activeHoldKinds(await filing)).toEqual([XX_CURATIVE_MORATORIUM])
  })
})

describe('a case filed while a town case moves', () => {
  it('holds a case whose filing commits first, from the declaration', async () => {
    const town = await curative()
    const draft = await draftSubdivision('2027-03-30')
    const gate = heldBeforeCommit(db())
    const filing = submitDraft(draft, '2027-03-30', gate.db)
    await gate.written
    const declaring = townMove(town, 'declare_invalidity', '2027-04-01')
    const waited = await blockedOrSettled(db(), declaring)
    gate.commit()
    await filing
    expect(await declaring).toMatchObject({ ok: true })
    expect(waited).toBe('blocked')
    expect(await holdRows(draft)).toEqual([
      expect.objectContaining({ holdKind: XX_CURATIVE_MORATORIUM, placedOn: '2027-04-01' }),
    ])
  })
})

describe('opening a town case', () => {
  it('waits for an office closure edit before it numbers the case', async () => {
    await curative()
    const closure = await holdOpen(db(), (tx) => lockClosuresExclusive(tx))
    const running = postOpenTownCase(openTownCaseAction, XX_CURATIVE_KEY, '2027-03-26')
    const waited = await blockedOrSettled(db(), running)
    const free = await counterIsFree()
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
