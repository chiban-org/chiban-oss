import { desc } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { townCases } from '@/db/schema'
import { openEnforcementCase } from '@/features/enforcement/cases'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { activeHolds } from '@/features/lifecycle/holds/caseHolds'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LinkKind, StatePack } from '@/features/packs/schema'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  XX_CURATIVE_KEY,
  XX_CURATIVE_MORATORIUM,
  XX_TOWN_CASE_PACK,
} from '@/test/packs/xx/townCase'
import { postAction, submitPanelForm } from '@/test/panelForm'

const { openTownCaseAction } = await import('@/app/(staff)/staff/town-cases/actions')

const signal = new AbortController().signal
const at = (s: string) => new Date(`${s}T16:00:00Z`)

const ENFORCEMENT_REACH: LinkKind = {
  key: 'xx.curative_enforcement_reach',
  label: 'Enforcement held by the curative amendment',
  shape: 'town',
  from: 'town_case',
  to: 'enforcement_case',
  holdsReach: [
    {
      holdKind: XX_CURATIVE_MORATORIUM,
      to: { caseKinds: ['enforcement_case'], inCategory: ['intake', 'open'] },
    },
  ],
}

const PACK: StatePack = {
  ...XX_TOWN_CASE_PACK,
  manifest: {
    ...XX_TOWN_CASE_PACK.manifest,
    linkKinds: [...(XX_TOWN_CASE_PACK.manifest.linkKinds ?? []), ENFORCEMENT_REACH],
  },
}

let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  setActivePackForTest(PACK)
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db, { pack: PACK, classificationKey: 'xx.board_variance' })
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function enforcementCase(on: string): Promise<CaseRef> {
  const opened = await openEnforcementCase(
    handle.db,
    world.staff,
    { locationText: '4 Quarry Lane' },
    signal,
    at(on),
  )
  if (!opened.ok) throw new AppError(ErrorIds.DB_INVARIANT, opened.error)
  return { kind: 'enforcement_case', id: opened.value.caseId }
}

async function declaredCurative(on: string): Promise<CaseRef> {
  const opened = await postAction(
    handle.db,
    world.admin,
    openTownCaseAction,
    {
      subject: 'Curative amendment challenge',
      applicantName: '',
      filedOn: '2027-03-25',
      lifecycleKey: XX_CURATIVE_KEY,
    },
    at('2027-03-25'),
  )
  expect(opened).toMatchObject({ ok: true })
  const [row] = await handle.db
    .select({ id: townCases.id })
    .from(townCases)
    .orderBy(desc(townCases.createdAt))
    .limit(1)
  const town: CaseRef = { kind: 'town_case', id: row?.id ?? '' }
  expect(
    await submitPanelForm(
      handle.db,
      world.staff,
      town,
      'declare_invalidity',
      { acted_on: on },
      at(on),
    ),
  ).toMatchObject({ ok: true })
  return town
}

async function holdKinds(ref: CaseRef): Promise<string[]> {
  return (await activeHolds(handle.db, ref)).map((h) => h.holdKind)
}

describe('a town case hold that reaches enforcement cases', () => {
  it('holds an enforcement case already open when the town case moves', async () => {
    const existing = await enforcementCase('2027-03-02')
    await declaredCurative('2027-04-01')
    expect(await holdKinds(existing)).toEqual([XX_CURATIVE_MORATORIUM])
  })

  it('releases the enforcement cases it held when the amendment is adopted', async () => {
    const existing = await enforcementCase('2027-03-02')
    const town = await declaredCurative('2027-04-01')
    const later = await enforcementCase('2027-04-20')
    expect(
      await submitPanelForm(
        handle.db,
        world.staff,
        town,
        'adopt_amendment',
        { acted_on: '2027-06-01' },
        at('2027-06-01'),
      ),
    ).toMatchObject({ ok: true })
    expect([await holdKinds(existing), await holdKinds(later)]).toEqual([[], []])
  })

  it('holds an enforcement case opened after the town case moved', async () => {
    await declaredCurative('2027-04-01')
    expect(await holdKinds(await enforcementCase('2027-04-20'))).toEqual([XX_CURATIVE_MORATORIUM])
  })
})
