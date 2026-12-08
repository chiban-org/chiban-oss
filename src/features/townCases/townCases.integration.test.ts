import { describe, expect, it } from 'vitest'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { sweepEachCaseOnItsOwn } from '@/features/lifecycle/runner/sweep'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { TestDb } from '@/test/db'
import {
  XX_BYLAW_KEY,
  XX_CURATIVE_KEY,
  XX_CURATIVE_LAPSE,
  XX_CURATIVE_MORATORIUM,
  XX_INTERIM_WINDOW,
} from '@/test/packs/xx/townCase'
import { postAction } from '@/test/panelForm'
import {
  activeHoldKinds,
  at,
  clocksOf,
  fileSubdivision,
  fileVariance,
  holdRows,
  latestTownCase,
  postOpenTownCase,
  townCaseWorld,
  townClocks,
  townMoved,
  tw,
} from '@/test/townCaseWorld'
import type { CivilDate } from '@/types/civilDate'

const { openTownCaseAction } = await import('@/app/(staff)/staff/town-cases/actions')

townCaseWorld()

const db = (): TestDb['db'] => tw.handle.db
const signal = new AbortController().signal

async function opened(lifecycleKey: string, filedOn = '2027-03-25'): Promise<CaseRef> {
  expect(await postOpenTownCase(openTownCaseAction, lifecycleKey, filedOn)).toMatchObject({
    ok: true,
  })
  return await latestTownCase()
}

describe('opening a town case from the town cases page', () => {
  it('opens it with a town case number in its initial state', async () => {
    const town = await opened(XX_CURATIVE_KEY)
    expect((await latestTownCase()).number).toMatch(/^TC-2027-\d{4}$/)
    expect(await loadCaseRow(db(), town)).toMatchObject({
      state: 'filed',
      stateCategory: 'intake',
    })
  })

  it('refuses staff who cannot change town settings', async () =>
    expect(
      await postAction(
        db(),
        tw.world.staff,
        openTownCaseAction,
        {
          subject: 'Petition',
          applicantName: '',
          filedOn: '2027-03-25',
          lifecycleKey: XX_CURATIVE_KEY,
        },
        at('2027-03-25'),
      ),
    ).toMatchObject({ ok: false }))

  it('refuses a lifecycle that is not a town case lifecycle', async () =>
    expect(await postOpenTownCase(openTownCaseAction, 'xx.permit', '2027-03-25')).toMatchObject({
      ok: false,
      fieldErrors: { lifecycleKey: expect.any(String) },
    }))
})

describe('a curative amendment that holds the subdivisions it reaches', () => {
  it('holds every open subdivision while the declaration stands, and not other kinds', async () => {
    const subdivision = await fileSubdivision('2027-03-02')
    const variance = await fileVariance('2027-03-02')
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    expect(await activeHoldKinds(subdivision)).toEqual([XX_CURATIVE_MORATORIUM])
    expect(await activeHoldKinds(variance)).toEqual([])
  })

  it('holds a subdivision filed later, from its filing day', async () => {
    await fileSubdivision('2027-03-02')
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    const later = await fileSubdivision('2027-04-20')
    expect(await holdRows(later)).toEqual([
      expect.objectContaining({ holdKind: XX_CURATIVE_MORATORIUM, placedOn: '2027-04-20' }),
    ])
  })

  it('holds a subdivision recorded later but dated before the declaration from the declaration', async () => {
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    const backdated = await fileSubdivision('2027-03-28')
    expect(await holdRows(backdated)).toEqual([
      expect.objectContaining({ holdKind: XX_CURATIVE_MORATORIUM, placedOn: '2027-04-01' }),
    ])
  })

  it('holds a later subdivision when the declaration reached no case', async () => {
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    const later = await fileSubdivision('2027-04-20')
    expect(await activeHoldKinds(later)).toEqual([XX_CURATIVE_MORATORIUM])
  })

  it('does not hold a later case of another kind', async () => {
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    expect(await activeHoldKinds(await fileVariance('2027-04-20'))).toEqual([])
  })

  it('releases every held case when the amendment is adopted', async () => {
    const subdivision = await fileSubdivision('2027-03-02')
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    const later = await fileSubdivision('2027-04-20')
    const held = [await activeHoldKinds(subdivision), await activeHoldKinds(later)]
    await townMoved(curative, 'adopt_amendment', '2027-06-01')
    expect(held).toEqual([[XX_CURATIVE_MORATORIUM], [XX_CURATIVE_MORATORIUM]])
    expect([await activeHoldKinds(subdivision), await activeHoldKinds(later)]).toEqual([[], []])
  })

  it('does not hold a subdivision filed after the amendment is adopted', async () => {
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    await townMoved(curative, 'adopt_amendment', '2027-06-01')
    expect(await holdRows(await fileSubdivision('2027-06-10'))).toEqual([])
  })

  it('starts the lapse period on the declaration', async () => {
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    expect(await townClocks(curative)).toEqual([
      expect.objectContaining({
        ruleKey: XX_CURATIVE_LAPSE,
        caseKind: 'town_case',
        startDate: '2027-04-01',
        status: 'running',
      }),
    ])
  })

  it('lapses by law when the period runs out, releasing every held case', async () => {
    const subdivision = await fileSubdivision('2027-03-02')
    const curative = await opened(XX_CURATIVE_KEY)
    await townMoved(curative, 'declare_invalidity', '2027-04-01')
    const swept = await sweepEachCaseOnItsOwn(
      db(),
      '2027-10-01' as CivilDate,
      signal,
      at('2027-10-01'),
    )
    expect(swept.failures).toEqual([])
    expect(await loadCaseRow(db(), curative)).toMatchObject({ state: 'lapsed' })
    expect(await activeHoldKinds(subdivision)).toEqual([])
  })
})

describe('a bylaw notice that reaches later applications', () => {
  it('delivers the bylaw notice only to applications filed after it, with its date', async () => {
    const bylaw = await opened(XX_BYLAW_KEY)
    await townMoved(bylaw, 'publish', '2027-04-01')
    const before = await fileVariance('2027-03-30')
    const after = await fileVariance('2027-04-05')
    expect(await clocksOf(before, XX_INTERIM_WINDOW)).toEqual([])
    expect(await clocksOf(after, XX_INTERIM_WINDOW)).toEqual([
      expect.objectContaining({ startDate: '2027-04-01', status: 'running' }),
    ])
  })
})
