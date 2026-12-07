import { describe, expect, it } from 'vitest'
import { hearingsServing } from '@/features/hearings/caseOwner'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import {
  clockOf,
  consolidatedWorld,
  cw,
  HEARING_ON,
  hearingRow,
  markHeld,
  markNoticed,
  meetingOn,
  noticeSetOf,
  postHeld,
  projectRowIsFree,
  scheduleHearing,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_AFTER_HEARING } from '@/test/packs/xx/consolidatedHearing'

const db = (): TestDb['db'] => cw.handle.db

consolidatedWorld()

describe('a hearing owned by a project case (RCW 36.70B.060)', () => {
  it('lists a project hearing on each member', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    expect((await hearingsServing(db(), cw.subdivision)).map((h) => h.id)).toEqual([hearing])
    expect((await hearingsServing(db(), cw.variance)).map((h) => h.id)).toEqual([hearing])
  })

  it("starts each member's hearing clock when the project hearing is held", async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    await markHeld(hearing, HEARING_ON)
    expect(await clockOf(cw.subdivision, XX_AFTER_HEARING)).toMatchObject({
      startDate: HEARING_ON,
    })
    expect(await clockOf(cw.variance, XX_AFTER_HEARING)).toMatchObject({ startDate: HEARING_ON })
  })

  it('owns the notice set by the project case', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const { ownerCaseKind, ownerCaseId } = await noticeSetOf(hearing)
    expect({ ownerCaseKind, ownerCaseId }).toEqual({
      ownerCaseKind: 'project_case',
      ownerCaseId: cw.project.id,
    })
  })

  it('keeps an application hearing exactly as before', async () => {
    const hearing = await scheduleHearing(cw.variance, await meetingOn(HEARING_ON))
    expect(await hearingRow(hearing)).toMatchObject({
      caseKind: 'application',
      caseId: cw.variance,
      applicationId: cw.variance,
    })
  })

  it('waits for an office closure edit before it locks the project case', async () => {
    const meetingId = await meetingOn(HEARING_ON)
    const closure = await holdOpen(cw.handle.db, (tx) => lockClosuresExclusive(tx))
    const running = scheduleProjectHearing(cw.project, meetingId)
    const waited = await blockedOrSettled(cw.handle.db, running)
    const free = await projectRowIsFree(cw.project)
    await closure.commit()
    await running
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('waits for an office closure edit before it marks a project hearing held', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    await markNoticed(hearing, HEARING_ON)
    const closure = await holdOpen(cw.handle.db, (tx) => lockClosuresExclusive(tx))
    const running = postHeld(hearing, HEARING_ON)
    const waited = await blockedOrSettled(cw.handle.db, running)
    const free = await projectRowIsFree(cw.project)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })
})
