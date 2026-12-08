import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, feeAssessments } from '@/db/schema'
import { markComplete } from '@/features/building/completeness'
import { setActivePackForTest } from '@/features/packs/registry'
import type { PackRule, StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { applicationMover, at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { sweep } from '@/test/lifecycleFixtures'
import { XX_PACK } from '@/test/packs/xx/index'
import { xxPackWith } from '@/test/packs/xx/variants'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const RULES: PackRule[] = XX_PACK.manifest.rules.map((r) =>
  r.key === 'xx.bp.decision' && r.kind === 'clock'
    ? {
        ...r,
        consequence: {
          kind: 'fees_barred',
          text: 'If the town does not decide in time, it may not charge approval fees.',
        },
      }
    : r,
)

const FEES_BARRED_PACK: StatePack = xxPackWith({
  manifest: { rules: RULES },
  pack: { ruleAreas: [{ title: 'All rules', rules: RULES }] },
})

let handle: TestDb
let world: AppLifecycleWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, FEES_BARRED_PACK)
  await publishReviewlessPermit(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a decision recorded after its fee bar elapsed', () => {
  it('records the approval and assesses no approval fees', async () => {
    const permit = await filedCase(handle.db, world, 'REV')
    const marked = await markComplete(
      handle.db,
      world.staff,
      { applicationId: permit.id, completedDate: '2027-03-03' as CivilDate },
      signal,
      at('2027-03-03'),
    )
    expect(marked).toMatchObject({ ok: true })
    await sweep(handle.db, '2027-03-25')
    const decided = await applicationMover(handle.db, world).move(
      permit.id,
      world.staff,
      { purpose: 'decide', outcome: 'approved' },
      '2027-03-25',
    )
    expect(decided).toMatchObject({ ok: true })
    const [app] = await handle.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, permit.id))
    expect(app?.state).toBe('decided')
    const approval = await handle.db
      .select()
      .from(feeAssessments)
      .where(
        and(eq(feeAssessments.applicationId, permit.id), eq(feeAssessments.stage, 'at_approval')),
      )
    expect(approval).toEqual([])
  })
})
