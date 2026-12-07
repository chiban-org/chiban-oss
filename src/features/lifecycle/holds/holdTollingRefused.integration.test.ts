import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { auditLog } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import { makeTestDb, type TestDb } from '@/test/db'
import { type HoldModelWorld, setupHoldModelWorld } from '@/test/holdModelWorld'
import { XX_HM } from '@/test/packs/xx/holdKinds'
import { XX_HOLD_MODEL_PACK } from '@/test/packs/xx/holdModel'

function withoutTollingOn(pack: StatePack, ruleKey: string): StatePack {
  const patch = <T>(rule: T): T =>
    (rule as ClockRule).key === ruleKey ? { ...rule, allowedAdjustments: [] } : rule
  return {
    ...pack,
    manifest: { ...pack.manifest, rules: pack.manifest.rules.map(patch) },
    ruleAreas: pack.ruleAreas.map((area) => ({ ...area, rules: area.rules.map(patch) })),
  }
}

let handle: TestDb
let w: HoldModelWorld
let app: string

beforeEach(async () => {
  handle = await makeTestDb()
  w = await setupHoldModelWorld(handle.db, withoutTollingOn(XX_HOLD_MODEL_PACK, XX_HM.completeness))
  app = await w.open()
  await w.moveOn(app, 'deficiency_notice', '2027-04-11')
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function refusals(clockId: string) {
  return await handle.db
    .select()
    .from(auditLog)
    .where(eq(auditLog.action, 'clock.tolling_refused'))
    .then((rows) => rows.filter((r) => r.entityId === clockId))
}

describe('a hold released over a clock whose rule allows no tolling', () => {
  it('leaves that clock stopped and records the refusal', async () => {
    const completeness = await w.clockOf(app, XX_HM.completeness)
    expect(completeness.status).toBe('stopped')
    await w.moveOn(app, 'cure_deficiency', '2027-04-20')
    expect((await w.clockOf(app, XX_HM.completeness)).status).toBe('stopped')
    expect(await refusals(completeness.id)).toHaveLength(1)
  })

  it('resumes a paused clock whose rule allows tolling and records no refusal', async () => {
    const overall = await w.clockOf(app, XX_HM.overall)
    await w.moveOn(app, 'cure_deficiency', '2027-04-20')
    expect((await w.clockOf(app, XX_HM.overall)).status).toBe('running')
    expect(await refusals(overall.id)).toEqual([])
  })
})
