import { ME_PACK } from '@packs/me'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cureNotices, orderCourtSteps, orderServiceRecipients } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { cureHelpers } from '@/test/cureFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { setupEnforcementWorld } from '@/test/enforcementFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CURE } from '@/test/packs/xx/cure'
import {
  closeOn,
  dueWorld,
  judgmentStep,
  serveTwo,
  TODAY_ANSWER_DUES,
  TODAY_APPEAL_DUE,
  TODAY_CLOSURE_DUES,
  TODAY_CURE_DUE,
} from '@/test/packs/xx/vocabulary/clockStartsDues'

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const dueOf = (stored: unknown) => (stored as { due: string } | null)?.due ?? null

async function answerDues(ids: { owner: string; tenant: string }) {
  const rows = await handle.db.select().from(orderServiceRecipients)
  const of = (id: string) => dueOf(rows.find((r) => r.id === id)?.answerDue)
  return { owner: of(ids.owner), tenant: of(ids.tenant) }
}

async function appealDue(stepId: string) {
  const [row] = await handle.db.select().from(orderCourtSteps).where(eq(orderCourtSteps.id, stepId))
  return dueOf(row?.appealDue)
}

async function cureDue(caseId: string) {
  const [row] = await handle.db.select().from(cureNotices).where(eq(cureNotices.caseId, caseId))
  return dueOf(row?.cureDue)
}

describe('order answer and judgment appeal dues as the snapshot writers compute them today', () => {
  beforeEach(() => setActivePackForTest(XX_PACK))

  it('dues each served recipient from its own service date', async () => {
    const w = await dueWorld(handle.db)
    expect(await answerDues(await serveTwo(w))).toEqual(TODAY_ANSWER_DUES)
  })

  it('dues a judgment appeal from the judgment date', async () => {
    const w = await dueWorld(handle.db)
    await serveTwo(w)
    expect(await appealDue(await judgmentStep(w))).toBe(TODAY_APPEAL_DUE)
  })

  it('moves an answer due once when the office closes on it', async () => {
    const w = await dueWorld(handle.db)
    const ids = await serveTwo(w)
    const { closedOn, owner, tenant } = TODAY_CLOSURE_DUES.answer
    await closeOn(handle.db, w.admin, closedOn)
    expect(await answerDues(ids)).toEqual({ owner, tenant })
  })

  it('moves a judgment appeal due once when the office closes on it', async () => {
    const w = await dueWorld(handle.db)
    await serveTwo(w)
    const step = await judgmentStep(w)
    await closeOn(handle.db, w.admin, TODAY_CLOSURE_DUES.appeal.closedOn)
    expect(await appealDue(step)).toBe(TODAY_CLOSURE_DUES.appeal.due)
  })
})

describe.each([
  ['xx', XX_CURE, 'xx.enf.cure_notice'],
  ['me', ME_PACK, 'me.enf.cure'],
] as const)('a %s cure due as the snapshot writer computes it today', (name, pack, ruleKey) => {
  beforeEach(() => setActivePackForTest(pack))

  async function sentCase() {
    const world = await setupEnforcementWorld(handle.db)
    const cure = cureHelpers(handle.db, world)
    const { caseId, findingIds } = await cure.foundCase()
    await cure.chooseCure(caseId, ruleKey)
    const sent = await cure.send(caseId, findingIds)
    expect(sent).toMatchObject({ ok: true })
    return { caseId, admin: world.admin }
  }

  it('dues the cure from the notice date', async () => {
    const { caseId } = await sentCase()
    expect(await cureDue(caseId)).toBe(TODAY_CURE_DUE)
  })

  it('moves the cure due once when the office closes on it', async () => {
    const { caseId, admin } = await sentCase()
    await closeOn(handle.db, admin, TODAY_CLOSURE_DUES.cure.closedOn)
    expect(await cureDue(caseId)).toBe(TODAY_CLOSURE_DUES.cure[name])
  })
})
