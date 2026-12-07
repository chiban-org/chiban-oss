import { sql } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sweepEachCaseOnItsOwn } from '@/features/lifecycle/runner/sweep'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ClockRule, StatePack } from '@/features/packs/schema'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { blockedOrSettled, holdOpen } from '@/test/lockWait'
import { XX_VESTING_KEYS as K, XX_VESTING_PACK } from '@/test/packs/xx/vesting'
import { setupVestingWorld } from '@/test/vestingWorld'
import type { CivilDate } from '@/types/civilDate'

const REVIEW_LAPSES = 'review_lapses'

function lawFired(rule: ClockRule): ClockRule {
  return rule.key === K.review
    ? { ...rule, consequence: { kind: 'lifecycle_outcome', text: 'The review lapses by law.' } }
    : rule
}

const RULES = XX_VESTING_PACK.manifest.rules.map((r) => (r.kind === 'clock' ? lawFired(r) : r))

const LAW_PACK: StatePack = {
  ...XX_VESTING_PACK,
  ruleAreas: [{ title: 'All rules', rules: RULES }],
  manifest: {
    ...XX_VESTING_PACK.manifest,
    rules: RULES,
    classifications: XX_VESTING_PACK.manifest.classifications.map((c) =>
      ['xx.building_permit', 'xx.trade_permit'].includes(c.key)
        ? { ...c, mandatoryRuleKeys: [...c.mandatoryRuleKeys, K.review] }
        : c,
    ),
    lifecycles: (XX_VESTING_PACK.manifest.lifecycles ?? []).map((l) =>
      l.caseKind !== 'application' || !l.transitions.some((t) => t.key === 'approve_site_plan')
        ? l
        : {
            ...l,
            transitions: [
              ...l.transitions,
              {
                key: REVIEW_LAPSES,
                label: 'The review lapses',
                from: ['submitted', 'under_review', 'decided', 'issued'],
                action: { type: 'staff_action' },
                actors: ['operation_of_law'],
                citation: {
                  label: 'Vellmora Permit Act 43',
                  url: 'https://laws.example/vellmora/permit-act',
                },
                operationOfLaw: {
                  clock: K.review,
                  trigger: 'on_elapse',
                  effectiveOn: 'original_due',
                },
              },
            ],
          },
    ),
  },
}

const SWEPT_ON = '2027-08-01'

let handle: TestDb
let v: Awaited<ReturnType<typeof setupVestingWorld>>

beforeEach(async () => {
  handle = await makeTestDb()
  v = await setupVestingWorld(handle.db, LAW_PACK)
})

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function rowIsFree(id: string): Promise<boolean> {
  try {
    await handle.db.transaction((tx) =>
      tx.execute(sql`select id from applications where id = ${id} for update nowait`),
    )
    return true
  } catch {
    return false
  }
}

describe('the daily sweep of a case linked for vesting', () => {
  it('locks the linked permits in id order before it locks the swept case', async () => {
    const first = await v.fileFirstPermit('2027-03-01')
    const second = await v.fileLaterPermit('2027-05-03', { seriesOf: first })
    const [lower = '', higher = ''] = [first, second].sort()
    await v.complete(higher, '2027-05-10')
    const holder = await holdOpen(handle.db, (tx) =>
      tx.execute(sql`select id from applications where id = ${lower} for update`),
    )
    const running = sweepEachCaseOnItsOwn(
      handle.db,
      SWEPT_ON as CivilDate,
      new AbortController().signal,
      at(SWEPT_ON),
    )
    const waited = await blockedOrSettled(handle.db, running)
    const sweptFree = await rowIsFree(higher)
    await holder.commit()
    const swept = await running
    expect({ waited, sweptFree, fired: swept.fired.length }).toEqual({
      waited: 'blocked',
      sweptFree: true,
      fired: 1,
    })
    expect((await v.lastMoveOf(higher))?.transitionKey).toBe(REVIEW_LAPSES)
  })
})
