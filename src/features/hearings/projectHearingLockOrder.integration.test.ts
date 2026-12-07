import { sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  consolidatedWorld,
  cw,
  HEARING_ON,
  meetingOn,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled } from '@/test/lockWait'

const db = (): TestDb['db'] => cw.handle.db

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
  it('waits for the member before it locks the project case, so neither deadlocks', async () => {
    const meetingId = await meetingOn(HEARING_ON)
    const decision = decisionHoldingMember(cw.variance, cw.project.id)
    await decision.memberLocked
    const scheduling = scheduleProjectHearing(cw.project, meetingId)
    const waited = await blockedOrSettled(db(), scheduling)
    decision.proceed()
    const outcomes = await Promise.allSettled([decision.done, scheduling])
    expect({ waited, outcomes: outcomes.map((o) => o.status) }).toEqual({
      waited: 'blocked',
      outcomes: ['fulfilled', 'fulfilled'],
    })
  })
})
