import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { clocks } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { saveAnswer } from '@/features/determinations/answers'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import {
  applyRuleTransition,
  previewRuleTransition,
  type RuleTransition,
} from '@/features/packs/ruleTransitions'
import type { ClockRule } from '@/features/packs/schema'
import { makeApplication, type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const SYSTEM = { kind: 'system' as const, job: 'rules:migrate' }
const DECISION_KEY = 'nh.pb.decision'
const REGIONAL_KEY = 'nh.regional_impact'
const START = '2027-03-01'
let handle: TestDb
let world: PermitWorld

function decisionV2(): ClockRule {
  const base = ruleByKey(loadPack(), DECISION_KEY, 1)
  if (base.kind !== 'clock') throw new Error('shape')
  return {
    ...base,
    version: 2,
    length: {
      unit: 'days',
      cases: [{ when: { fact: 'determination', key: REGIONAL_KEY, is: true }, value: 90 }],
      otherwise: 60,
    },
  }
}

const PACK = { ...loadPack(), rules: [...loadPack().rules, decisionV2()] }

const TRANSITION: RuleTransition = {
  id: 'regional-switch',
  ruleKey: DECISION_KEY,
  fromVersion: 1,
  toVersion: 2,
  policy: 'switch',
  reason: 'Decision period shortened',
}

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

async function regionalDecisionClock() {
  const app = await makeApplication(handle.db, world, { state: 'under_review' })
  await handle.db.transaction((tx) =>
    saveAnswer(tx, {
      applicationId: app.applicationId,
      determinationKey: REGIONAL_KEY,
      answer: 'yes',
      determinedBy: world.staff.userId,
      determinedOn: START,
    }),
  )
  const [clock] = await handle.db
    .insert(clocks)
    .values({
      caseKind: 'application',
      caseId: app.applicationId,
      ruleKey: DECISION_KEY,
      ruleVersion: 1,
      packVersion: PACK.version,
      startEvent: 'application_accepted',
      startDate: START,
      lengthValue: 95,
      lengthUnit: 'days',
      countingMethod: '95 calendar days',
      computedDue: '2027-06-04',
      currentDue: '2027-06-04',
      source: 'pack_rule',
    })
    .returning()
  if (clock === undefined) throw new Error('no clock')
  return { applicationId: app.applicationId, clock }
}

describe('a rule switch on a clock whose length depends on a recorded determination', () => {
  it('previews the length the recorded regional impact finding selects', async () => {
    await regionalDecisionClock()
    const preview = await previewRuleTransition(
      handle.db,
      TRANSITION,
      '2027-03-10' as CivilDate,
      signal,
      PACK,
    )
    expect(preview.affected.map((row) => row.newDue)).toEqual(['2027-05-30'])
  })

  it('starts the replacement clock with the length the recorded finding selects', async () => {
    const { applicationId, clock } = await regionalDecisionClock()
    expect((await applyRuleTransition(handle.db, SYSTEM, TRANSITION, signal, PACK)).ok).toBe(true)
    const rows = await handle.db.select().from(clocks).where(clocksOfApplication(applicationId))
    const fresh = rows.find((c) => c.id !== clock.id)
    expect(fresh).toMatchObject({ ruleVersion: 2, lengthValue: 90, computedDue: '2027-05-30' })
  })
})
