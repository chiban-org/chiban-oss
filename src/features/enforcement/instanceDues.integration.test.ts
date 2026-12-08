import { ME_PACK } from '@packs/me'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks, cureNotices, notificationOutbox } from '@/db/schema'
import { hasCapability } from '@/features/authz/capabilities'
import { curePeriodOpen } from '@/features/citations/curePeriod'
import { recordServiceEvent } from '@/features/enforcement/serviceEvents'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { clocksDailyJob } from '@/jobs/clocksDaily'
import { runJob } from '@/jobs/defineJob'
import { closureLockFirst } from '@/test/caseLockRace'
import { CURE_DUE, CURE_OCCUPANT, cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { at } from '@/test/enforcementCaseFixtures'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { uploadProof } from '@/test/enforcementServiceFixtures'
import { listTwoRecipients } from '@/test/orderServiceFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CURE } from '@/test/packs/xx/cure'
import {
  answerFor,
  closeOn,
  dueWorld,
  judgmentStep,
  serveTwo,
  TODAY_ANSWER_DUES,
  TODAY_APPEAL_DUE,
  TODAY_CLOSURE_DUES,
  TODAY_CURE_DUE,
} from '@/test/packs/xx/vocabulary/clockStartsDues'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function clocksOf(owner: CaseRef) {
  return await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.caseKind, owner.kind), eq(clocks.caseId, owner.id)))
}

describe('order answer and judgment appeal dues on clocks', () => {
  beforeEach(() => setActivePackForTest(XX_PACK))

  it('starts one answer clock per served recipient, due as today', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    const answers = (await clocksOf(w.order)).filter((c) => c.ruleKey === 'xx.enf.answer')
    const dueBy = (id: string) => answers.find((c) => c.instanceKey === id)
    expect(answers).toHaveLength(2)
    expect({ owner: dueBy(ids.owner)?.currentDue, tenant: dueBy(ids.tenant)?.currentDue }).toEqual(
      TODAY_ANSWER_DUES,
    )
    expect(answers.map((c) => c.status)).toEqual(['running', 'running'])
    const panel = await loadCasePanel(handle.db, w.order, w.officer, signal, at('2027-02-09'))
    expect(panel?.clocks.map((c) => c.due).sort()).toEqual([
      TODAY_ANSWER_DUES.owner,
      TODAY_ANSWER_DUES.tenant,
    ])
  })

  it('meets only the answering recipient clock', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    expect(await answerFor(w, ids.owner, '2027-02-10')).toMatchObject({ ok: true })
    const answers = await clocksOf(w.order)
    expect(answers.find((c) => c.instanceKey === ids.owner)).toMatchObject({
      status: 'met',
      metOn: '2027-02-10',
    })
    expect(answers.find((c) => c.instanceKey === ids.tenant)).toMatchObject({ status: 'running' })
  })

  it('starts one judgment appeal clock per judgment, due as today', async () => {
    const w = await dueWorld(handle.db)
    await serveTwo(w)
    const stepId = await judgmentStep(w)
    const appeal = (await clocksOf(w.order)).filter((c) => c.instanceKey === stepId)
    expect(appeal.map((c) => [c.currentDue, c.status])).toEqual([[TODAY_APPEAL_DUE, 'running']])
  })

  it('takes the closure lock before the order on the service entry point', async () => {
    const w = await dueWorld(handle.db)
    const [owner] = await listTwoRecipients(w, w.order, '2027-01-27')
    const input = {
      orderId: w.order.id,
      recipientId: owner,
      method: 'in_hand' as const,
      servedOn: '2027-02-01',
      serverName: 'Sheriff Dale',
      serverRole: 'sheriff' as const,
      proofDocumentId: await uploadProof(handle.db, w.store, w.officer, w.found.ref.id),
    }
    const race = await closureLockFirst(handle.db, w.order, () =>
      recordServiceEvent(handle.db, w.officer, input, signal, at('2027-02-01')),
    )
    expect(race.result).toMatchObject({ ok: true })
    expect({ waited: race.waited, free: race.free }).toEqual({ waited: 'blocked', free: true })
  })
})

describe.each([
  ['xx', XX_CURE, 'xx.enf.cure_notice'],
  ['me', ME_PACK, 'me.enf.cure'],
] as const)('%s cure dues on clocks', (name, pack, ruleKey) => {
  beforeEach(() => setActivePackForTest(pack))

  async function sentCase(occupant: typeof CURE_OCCUPANT | 'none' = 'none') {
    const world = await setupEnforcementWorld(handle.db)
    const cure = cureHelpers(handle.db, world)
    const { caseId, findingIds } = await cure.foundCase()
    await cure.chooseCure(caseId, ruleKey)
    expect(await cure.send(caseId, findingIds, occupant)).toMatchObject({ ok: true })
    return { ref: { kind: 'enforcement_case', id: caseId } as CaseRef, world, findingIds }
  }

  it('starts one cure clock per notice row on the case, due as today', async () => {
    const { ref, world } = await sentCase()
    const notices = await handle.db.select().from(cureNotices).where(eq(cureNotices.caseId, ref.id))
    const cure = (await clocksOf(ref)).filter((c) => c.instanceKey !== null)
    expect(cure.map((c) => [c.instanceKey, c.currentDue])).toEqual(
      notices.map((n) => [n.id, TODAY_CURE_DUE]),
    )
    expect(notices.map((n) => n.cureDue.due)).toEqual(notices.map(() => TODAY_CURE_DUE))
    const panel = await loadCasePanel(handle.db, ref, world.staff, signal, at('2027-03-02'))
    expect(panel?.clocks.map((c) => c.due)).toContain(TODAY_CURE_DUE)
  })

  it('keeps the cure period open for a citation through the cure clock due', async () => {
    const { ref, findingIds, world } = await sentCase()
    const open = (on: string) =>
      curePeriodOpen(handle.db, {
        caseId: ref.id,
        findingId: findingIds[0] ?? '',
        on: on as CivilDate,
      })
    expect(await open(TODAY_CURE_DUE)).toBe(true)
    expect(await open('2027-03-12')).toBe(false)
    await closeOn(handle.db, world.admin, TODAY_CLOSURE_DUES.cure.closedOn)
    expect(await open(TODAY_CLOSURE_DUES.cure[name])).toBe(true)
  })

  if (name === 'me') {
    it('marks the cure clock overdue the day after and notices each manager who can see it', async () => {
      const { ref } = await sentCase()
      const day = '2027-03-12' as CivilDate
      expect(CURE_DUE).toBe(TODAY_CURE_DUE)
      await runJob(handle.db, clocksDailyJob, { today: day }, signal)
      const [clock] = (await clocksOf(ref)).filter((c) => c.instanceKey !== null)
      expect(clock?.status).toBe('overdue')
      const queued = await handle.db
        .select()
        .from(notificationOutbox)
        .where(eq(notificationOutbox.event, 'case_clock_overdue'))
      const recipients = queued.map((q) => q.recipientUserId)
      expect(new Set(recipients).size).toBe(recipients.length)
      for (const userId of recipients) {
        expect(await hasCapability(handle.db, userId ?? '', 'enforcement.manage', signal)).toBe(
          true,
        )
      }
      expect(queued.length).toBeGreaterThan(0)
      expect(queued.every((q) => q.caseKind === 'enforcement_case' && q.caseId === ref.id)).toBe(
        true,
      )
    })

    it('marks both clocks of an owner and occupant notice overdue and notices each once per clock', async () => {
      const { ref } = await sentCase(CURE_OCCUPANT)
      await runJob(handle.db, clocksDailyJob, { today: '2027-03-12' as CivilDate }, signal)
      const cureClocks = (await clocksOf(ref)).filter((c) => c.instanceKey !== null)
      expect(cureClocks.map((c) => c.status)).toEqual(['overdue', 'overdue'])
      const queued = await handle.db
        .select()
        .from(notificationOutbox)
        .where(eq(notificationOutbox.event, 'case_clock_overdue'))
      const managers = new Set(queued.map((q) => q.recipientUserId))
      expect(queued.length).toBe(managers.size * 2)
    })
  }
})
