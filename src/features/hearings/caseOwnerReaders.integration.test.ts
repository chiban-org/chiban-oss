import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { agendaItems } from '@/db/schema'
import { hearingsServing } from '@/features/hearings/caseOwner'
import { endLink, linksOf } from '@/features/lifecycle/links/caseLinks'
import { refsBelongTo } from '@/features/lifecycle/store/refs'
import { noticeStatus } from '@/features/notices/noticeStatus'
import { lockClosuresExclusive } from '@/features/officeClosures/closureLock'
import { submitBoardApplication } from '@/test/boardFixtures'
import {
  at,
  consolidatedWorld,
  cw,
  HEARING_ON,
  hearingRow,
  LATER_ON,
  latestHearingOf,
  meetingOn,
  noticeSetOf,
  projectRowIsFree,
  scheduleHearing,
  scheduleProjectHearing,
} from '@/test/consolidatedHearingFixtures'
import type { TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { proofDocument } from '@/test/noticeFixtures'
import { postAction } from '@/test/panelForm'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

async function actions() {
  return await import('@/app/(staff)/staff/boards/hearings/actions')
}

async function continueTo(hearingId: string, date: string) {
  const { continueHearingAction } = await actions()
  return await postAction(
    db(),
    cw.world.staff,
    continueHearingAction,
    { hearingId, toMeetingId: await meetingOn(date), announced: 'no' },
    at('2027-04-02'),
  )
}

function refs(hearingIds: string[]) {
  return { documentIds: [], hearingIds, noticeSetIds: [], legislativeHearingIds: [] }
}

async function leaveProject(applicationId: string) {
  const [link] = await linksOf(db(), { kind: 'application', id: applicationId })
  await db().transaction((tx) => endLink(tx, link?.id ?? '', '2027-03-10' as CivilDate))
}

const db = (): TestDb['db'] => cw.handle.db

consolidatedWorld()

describe('readers of a hearing owned by a project case', () => {
  it('continues a project hearing under the same owner with a fresh project notice set', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    expect(await continueTo(hearing, LATER_ON)).toMatchObject({ ok: true })
    const next = await latestHearingOf(cw.project.id)
    expect(await hearingRow(next)).toMatchObject({
      caseKind: 'project_case',
      caseId: cw.project.id,
      applicationId: null,
      continuedFrom: hearing,
    })
    const { ownerCaseKind, ownerCaseId } = await noticeSetOf(next)
    expect({ ownerCaseKind, ownerCaseId }).toEqual({
      ownerCaseKind: 'project_case',
      ownerCaseId: cw.project.id,
    })
  })

  it('waits for an office closure edit before continuing a project hearing', async () => {
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const closure = await holdOpen(cw.handle.db, (tx) => lockClosuresExclusive(tx))
    const running = continueTo(hearing, LATER_ON)
    const waited = await blockedOrSettled(cw.handle.db, running)
    const free = await projectRowIsFree(cw.project)
    await closure.commit()
    expect(await running).toMatchObject({ ok: true })
    expect({ waited, free }).toEqual({ waited: 'blocked', free: true })
  })

  it('lets a member cite the project hearing, but not a hearing of another application', async () => {
    const project = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const others = await scheduleHearing(cw.variance, await meetingOn(LATER_ON))
    const subdivision = { kind: 'application' as const, id: cw.subdivision }
    expect(await refsBelongTo(db(), subdivision, refs([project]))).toBe(true)
    expect(await refsBelongTo(db(), subdivision, refs([others]))).toBe(false)
  })

  it('refuses a proof of a project notice filed on an application outside the project', async () => {
    const outsider = await submitBoardApplication(db(), cw.world, 'BP', '2027-03-02')
    await leaveProject(outsider)
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const { setId } = await noticeSetOf(hearing)
    const items = (await noticeStatus(db(), setId, signal)).items
    const { recordProofAction } = await actions()
    const proof = (documentId: string) =>
      postAction(
        db(),
        cw.world.staff,
        recordProofAction,
        {
          itemIds: items[0]?.itemId ?? '',
          method: 'certified_mail',
          reference: 'RR-0001',
          effectiveOn: '2027-04-02',
          documentId,
        },
        at('2027-04-02'),
      )
    expect(items.length).toBeGreaterThan(0)
    expect(await proof(await proofDocument(db(), cw.world, outsider))).toMatchObject({ ok: false })
    expect(await proof(await proofDocument(db(), cw.world, cw.subdivision))).toMatchObject({
      ok: true,
    })
  })

  it('titles the agenda item of a project hearing with every member', async () => {
    await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    const { buildAgendaAction } = await actions()
    const meetingId = await meetingOn(HEARING_ON)
    expect(
      await postAction(db(), cw.world.staff, buildAgendaAction, { meetingId }, at('2027-04-02')),
    ).toMatchObject({ ok: true })
    const [item] = await db()
      .select({ title: agendaItems.title })
      .from(agendaItems)
      .where(eq(agendaItems.meetingId, meetingId))
    const numbers = await Promise.all(
      [cw.variance, cw.subdivision].map(async (id) => {
        const app = await db().query.applications.findFirst({ where: (a, o) => o.eq(a.id, id) })
        return app?.number ?? 'missing'
      }),
    )
    for (const number of numbers) expect(item?.title).toContain(number)
  })

  it('serves only the members a board hears, so a permit in the project is not noticed', async () => {
    const permit = await submitBoardApplication(db(), cw.world, 'BP', '2027-03-02')
    const hearing = await scheduleProjectHearing(cw.project, await meetingOn(HEARING_ON))
    expect(await hearingsServing(db(), permit)).toEqual([])
    expect((await hearingsServing(db(), cw.variance)).map((h) => h.id)).toEqual([hearing])
  })
})
