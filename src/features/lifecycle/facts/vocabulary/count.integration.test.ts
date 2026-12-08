import { describe, expect, it } from 'vitest'
import { blockedMoves } from '@/features/lifecycle/blockedMoves'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import type { TestDb } from '@/test/db'
import {
  cc,
  countedWorld,
  MEETINGS,
  panelMove,
  SCHEDULED_AT,
  scheduleOn,
} from '@/test/packs/xx/vocabulary/otherCasesCountWorld'

const signal = new AbortController().signal
const db = (): TestDb['db'] => cc.handle.db

const HEARINGS_UNMET = 'Not yet: no more than 3 hearing moves on the case and its linked cases.'
const CONTINUED_UNMET = 'Not yet: at least 2 xx.hearing_continued events on the case.'

countedWorld()

async function reasonsFor(ref: CaseRef, transitionKey: string): Promise<string[] | null> {
  const blocked = await blockedMoves(db(), ref, cc.world.staff, signal, SCHEDULED_AT)
  return blocked.find((m) => m.transitionKey === transitionKey)?.reasons ?? null
}

async function hearOn(ref: CaseRef, date: string) {
  expect(await scheduleOn(ref, date)).toMatchObject({ ok: true })
}

async function hearThreeTimes(ref: CaseRef) {
  await hearOn(ref, MEETINGS[0] ?? '')
  expect(await panelMove(ref, 'reopen_intake')).toMatchObject({ ok: true })
  await hearOn(ref, MEETINGS[1] ?? '')
  expect(await panelMove(ref, 'reopen_intake')).toMatchObject({ ok: true })
  await hearOn(ref, MEETINGS[2] ?? '')
  expect(await panelMove(ref, 'reopen_intake')).toMatchObject({ ok: true })
}

describe('count facts across a case and its links (Vellmora Permit Act 40)', () => {
  it('counts hearings on the case and on a linked case', async () => {
    await hearOn(cc.linked, MEETINGS[0] ?? '')
    await hearThreeTimes(cc.heard)
    expect(await reasonsFor(cc.heard, 'hold_hearing')).toEqual([HEARINGS_UNMET])
    expect(await scheduleOn(cc.heard, MEETINGS[3] ?? '')).toMatchObject({ ok: false })
  })

  it('leaves a fourth hearing open while only the case itself has three', async () => {
    await hearThreeTimes(cc.heard)
    expect(await reasonsFor(cc.heard, 'hold_hearing')).toBeNull()
  })

  it('does not count a superseded hearing move', async () => {
    await hearOn(cc.linked, MEETINGS[0] ?? '')
    await hearThreeTimes(cc.heard)
    expect(await panelMove(cc.heard, 'strike_hearing')).toMatchObject({ ok: true })
    expect(await reasonsFor(cc.heard, 'hold_hearing')).toBeNull()
    await hearOn(cc.heard, MEETINGS[3] ?? '')
  })

  it('counts each occurrence of an event on the case', async () => {
    await hearOn(cc.heard, MEETINGS[0] ?? '')
    expect(await panelMove(cc.heard, 'note_continuance')).toMatchObject({ ok: true })
    expect(await reasonsFor(cc.heard, 'close_continued')).toEqual([CONTINUED_UNMET])
    expect(await panelMove(cc.heard, 'note_continuance')).toMatchObject({ ok: true })
    expect(await reasonsFor(cc.heard, 'close_continued')).toBeNull()
    expect(await panelMove(cc.heard, 'close_continued')).toMatchObject({ ok: true })
  })
})
