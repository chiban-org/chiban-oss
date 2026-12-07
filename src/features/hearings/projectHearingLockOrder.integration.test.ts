import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { continueHearing } from '@/features/hearings/continuations'
import {
  consolidatedWorld,
  cw,
  HEARING_ON,
  LATER_ON,
  meetingOn,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'

const db = (): TestDb['db'] => cw.handle.db
const signal = new AbortController().signal

consolidatedWorld()

function decisionHoldingMember(memberId: string, projectCaseId: string) {
  let proceed: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    proceed = resolve
  })
  let held: () => void = () => undefined
  const memberLocked = new Promise<void>((resolve) => {
    held = resolve
  })
  const done = db().transaction(async (tx) => {
    await tx.execute(sql`select id from applications where id = ${memberId} for update`)
    held()
    await gate
    await tx.execute(sql`select id from project_cases where id = ${projectCaseId} for update`)
  })
  return { memberLocked, proceed, done }
}

describe('scheduling a project hearing while a member decision locks the member first', () => {
  it('neither deadlocks', async () => {
    const meetingId = await meetingOn(HEARING_ON)
    const decision = decisionHoldingMember(cw.variance, cw.project.id)
    await decision.memberLocked
    const scheduling = scheduleProjectHearing(cw.project, meetingId)
    await blockedOrSettled(db(), scheduling)
    decision.proceed()
    const outcomes = await Promise.allSettled([decision.done, scheduling])
    expect(outcomes.map((o) => o.status)).toEqual(['fulfilled', 'fulfilled'])
  })
})

function heldMarkHoldingProject(memberId: string, projectCaseId: string) {
  let proceed: () => void = () => undefined
  const gate = new Promise<void>((resolve) => {
    proceed = resolve
  })
  let held: () => void = () => undefined
  const projectLocked = new Promise<void>((resolve) => {
    held = resolve
  })
  const done = db().transaction(async (tx) => {
    await tx.execute(sql`select id from project_cases where id = ${projectCaseId} for update`)
    held()
    await gate
    await tx.execute(sql`select id from applications where id = ${memberId} for update`)
  })
  return { projectLocked, proceed, done }
}

describe('scheduling a project hearing while another hearing of the project is marked held', () => {
  it('neither deadlocks when the held mark locks the project before the member', async () => {
    const meetingId = await meetingOn(HEARING_ON)
    const marking = heldMarkHoldingProject(cw.variance, cw.project.id)
    await marking.projectLocked
    const scheduling = scheduleProjectHearing(cw.project, meetingId)
    const waited = await blockedOrSettled(db(), scheduling)
    marking.proceed()
    const outcomes = await Promise.allSettled([marking.done, scheduling])
    expect({ waited, outcomes: outcomes.map((o) => o.status) }).toEqual({
      waited: 'blocked',
      outcomes: ['fulfilled', 'fulfilled'],
    })
  })
})

describe('continuing a project hearing with new notice while a member decision locks the member first', () => {
  it('neither deadlocks', async () => {
    const hearingId = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const toMeetingId = await meetingOn(LATER_ON)
    const decision = decisionHoldingMember(cw.variance, cw.project.id)
    await decision.memberLocked
    const continuing = continueHearing(
      db(),
      cw.world.staff,
      { hearingId, toMeetingId, announcedAtMeeting: false },
      signal,
    )
    await blockedOrSettled(db(), continuing)
    decision.proceed()
    const outcomes = await Promise.allSettled([decision.done, continuing])
    expect(outcomes.map((o) => o.status)).toEqual(['fulfilled', 'fulfilled'])
    expect(await continuing).toMatchObject({ ok: true })
  })
})
