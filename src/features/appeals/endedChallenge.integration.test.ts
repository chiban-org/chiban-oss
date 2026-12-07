import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { setActivePackForTest } from '@/features/packs/registry'
import type { LifecycleTransition, StatePack } from '@/features/packs/schema'
import {
  type AppealCaseWorld,
  appealCaseSteps,
  appealRow,
  linksFrom,
  setupAppealCaseWorld,
  unwrap,
} from '@/test/appealCaseSteps'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { xxAppealCite } from '@/test/packs/xx/appealCaseLifecycles'
import { XX_APPEAL_CASES } from '@/test/packs/xx/appealLifecycles'
import { XX_BOARD_HEARING_KEY } from '@/test/packs/xx/hearingLifecycle'
import { postAction, postMoveForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const { addAppealNodeAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const REPLACE: LifecycleTransition = {
  key: 'replace_decision',
  label: 'Replace the decision',
  from: 'decided',
  to: 'decided',
  action: { type: 'staff_action' },
  actors: ['official'],
  effects: [{ type: 'supersede', transitions: ['decide'] }],
  citation: xxAppealCite('7'),
}

const REPLACING: StatePack = {
  ...XX_APPEAL_CASES,
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    lifecycles: (XX_APPEAL_CASES.manifest.lifecycles ?? []).map((l) =>
      l.key === XX_BOARD_HEARING_KEY ? { ...l, transitions: [...l.transitions, REPLACE] } : l,
    ),
  },
}

const signal = new AbortController().signal
let handle: TestDb
let w: AppealCaseWorld
let steps: ReturnType<typeof appealCaseSteps>

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupAppealCaseWorld(handle.db, REPLACING)
  steps = appealCaseSteps(handle.db, w)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function replaceDecision(on: string) {
  const ref: CaseRef = { kind: 'application', id: w.app }
  const [row] = await handle.db
    .select({ rowVersion: applications.rowVersion })
    .from(applications)
    .where(eq(applications.id, w.app))
  return await handle.db.transaction((tx) =>
    runMove(
      tx,
      {
        case: ref,
        transitionKey: REPLACE.key,
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: on },
        effectiveOn: on as CivilDate,
        decidedBy: { kind: 'person', userId: w.world.staff.userId },
        recordedBy: w.world.staff,
      },
      signal,
      at(on),
    ),
  )
}

async function appealMove(appealId: string, transitionKey: string, on: string) {
  const row = await appealRow(handle.db, appealId)
  return await postMoveForm(handle.db, w.world.staff, {
    ref: { kind: 'appeal', id: appealId },
    transitionKey,
    rowVersion: row?.rowVersion ?? 0,
    values: { acted_on: on },
    now: at(on),
  })
}

describe("an appeal's challenge link when the appeal ends", () => {
  it('refuses to supersede a decision an open appeal challenges', async () => {
    unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await replaceDecision('2027-04-25')).toMatchObject({ ok: false, error: 'effect_failed' })
  })

  it('ends the challenge link on withdrawal, so the decision can be superseded', async () => {
    const { appealId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    expect(await appealMove(appealId, 'withdraw', '2027-04-22')).toMatchObject({ ok: true })
    expect(await linksFrom(handle.db, appealId)).toEqual([
      expect.objectContaining({ targetTransitionId: w.decisionMoveId, endedOn: '2027-04-22' }),
    ])
    expect(await replaceDecision('2027-04-25')).toMatchObject({ ok: true })
  })

  it('keeps the link through a decided state and ends it when the appeal closes', async () => {
    const { appealId, nodeId } = unwrap(await steps.open('xx.zba_rehearing', '2027-04-20'))
    const denied = await postAction(
      handle.db,
      w.world.staff,
      addAppealNodeAction,
      {
        parentId: nodeId ?? '',
        kind: 'rehearing_outcome',
        outcome: 'denied',
        occurredOn: '2027-05-05',
        linked: 'no',
      },
      at('2027-05-05'),
    )
    expect(denied).toMatchObject({ ok: true })
    expect(await linksFrom(handle.db, appealId)).toEqual([
      expect.objectContaining({ endedOn: null }),
    ])
    expect(await appealMove(appealId, 'close', '2027-05-10')).toMatchObject({ ok: true })
    expect(await linksFrom(handle.db, appealId)).toEqual([
      expect.objectContaining({ endedOn: '2027-05-10' }),
    ])
  })
})
