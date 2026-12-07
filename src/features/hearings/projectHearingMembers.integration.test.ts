import { and, eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { caseLinks } from '@/db/schema'
import { buildAgenda, publishAgenda } from '@/features/agendas/agendas'
import { listApplicationsForViewer } from '@/features/applications/listForViewer'
import { loadActor } from '@/features/auth/actor'
import { inviteBoardMember } from '@/features/boards/members'
import { hearingsServing } from '@/features/hearings/caseOwner'
import { loadHearingView } from '@/features/hearings/views'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import {
  at,
  clockOf,
  consolidatedWorld,
  cw,
  HEARING_ON,
  markHeld,
  meetingOn,
  noticeSetOf,
  scheduleProjectHearing,
  underReview,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { makeTestStore } from '@/test/objectStore'
import { XX_AFTER_HEARING } from '@/test/packs/xx/consolidatedHearing'
import { submitPanelForm } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const db = (): TestDb['db'] => cw.handle.db

async function withdraw(applicationId: string) {
  expect(
    await submitPanelForm(
      db(),
      cw.world.staff,
      { kind: 'application', id: applicationId },
      'withdraw',
      { acted_on: '2027-04-02' },
      at('2027-04-02'),
    ),
  ).toMatchObject({ ok: true })
}

async function memberOf(boardId: string) {
  const invited = await inviteBoardMember(
    db(),
    createMemoryTransport(),
    cw.world.staff,
    {
      email: 'zba.member@alderpond.example',
      displayName: 'Member',
      boardId,
      title: 'member',
      termStart: '2020-01-01' as CivilDate,
    },
    signal,
  )
  if (!invited.ok) throw new Error(invited.error)
  const actor = await loadActor(db(), invited.value.userId, signal)
  if (actor === null) throw new Error('no actor')
  return actor
}

consolidatedWorld()

describe('the members a project hearing serves', () => {
  it('stops serving a member that has been withdrawn', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    await withdraw(cw.variance)
    expect(await hearingsServing(db(), cw.variance)).toEqual([])
    const view = await loadHearingView(db(), cw.world.staff, hearing, signal)
    expect(view?.members.map((m) => m.applicationId)).toEqual([cw.subdivision])
  })

  it('does not count for a member filed after its notice was given', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const late = await underReview(cw.world.zbaTypeKey)
    expect(await hearingsServing(db(), late)).toEqual([])
    await markHeld(hearing, HEARING_ON)
    expect(await clockOf(late, XX_AFTER_HEARING)).toBeUndefined()
    expect(await clockOf(cw.variance, XX_AFTER_HEARING)).toMatchObject({ startDate: HEARING_ON })
  })

  it('does not count for a member whose link was stamped before its notice but not yet visible', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const late = await underReview(cw.world.zbaTypeKey)
    const { setId } = await noticeSetOf(hearing)
    await db()
      .update(caseLinks)
      .set({
        createdAt: sql`(select created_at - interval '1 second' from notice_sets where id = ${setId})`,
      })
      .where(and(eq(caseLinks.toId, late), eq(caseLinks.fromKind, 'project_case')))
    expect(await hearingsServing(db(), late)).toEqual([])
    await markHeld(hearing, HEARING_ON)
    expect(await clockOf(late, XX_AFTER_HEARING)).toBeUndefined()
  })

  it('lets a seated member of the hearing board see every member on a published agenda', async () => {
    await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const meetingId = await meetingOn(HEARING_ON)
    const store = (await makeTestStore()).store
    await buildAgenda(db(), cw.world.staff, meetingId, signal)
    await publishAgenda(db(), store, cw.world.staff, meetingId, signal)
    const meeting = await db().query.boardMeetings.findFirst({
      where: (m, o) => o.eq(m.id, meetingId),
    })
    const member = await memberOf(meeting?.boardId ?? '')
    const seen = await listApplicationsForViewer(db(), member, { limit: 25 }, signal)
    expect(seen.rows.map((r) => r.id).sort()).toEqual([cw.subdivision, cw.variance].sort())
  })
})
