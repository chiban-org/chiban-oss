import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { setActivePackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
import { type AppLifecycleWorld, setupAppLifecycleWorld } from '@/test/appLifecycleWorld'
import { at } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import { filedCase, playTo, publishReviewlessPermit } from '@/test/laterCallerFixtures'
import { XX_PACK } from '@/test/packs/xx'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { XX_CITATION } from '@/test/packs/xx/phaseFourFields'
import type { CivilDate } from '@/types/civilDate'

const SLOT = 'xx.issuing_office'
const signal = new AbortController().signal

const SLOT_PACK: StatePack = {
  ...XX_PACK,
  manifest: {
    ...XX_PACK.manifest,
    authoritySlots: [
      {
        key: SLOT,
        label: 'Issuing office',
        citation: XX_CITATION,
        boardTypes: ['review_panel'],
        boundBy: 'town',
      },
    ],
    lifecycles: (XX_PACK.manifest.lifecycles ?? []).map((l) =>
      l.key !== XX_PERMIT_KEY
        ? l
        : {
            ...l,
            transitions: l.transitions.map((t) =>
              t.key === 'issue' ? { ...t, actors: [...t.actors, SLOT] } : t,
            ),
          },
    ),
  },
}

let handle: TestDb
let world: AppLifecycleWorld
let permit: CaseRef

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupAppLifecycleWorld(handle.db, SLOT_PACK)
  await publishReviewlessPermit(handle.db, world)
  permit = await filedCase(handle.db, world, 'REV')
  await playTo(handle.db, world, permit, ['complete', 'decide'])
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('a slot decider on a move that names the slot', () => {
  it('reaches the slot seam, which refuses until slots are built', async () => {
    const [row] = await handle.db
      .select({ rowVersion: applications.rowVersion })
      .from(applications)
      .where(eq(applications.id, permit.id))
    const moved = await handle.db.transaction((tx) =>
      runMove(
        tx,
        {
          case: permit,
          transitionKey: 'issue',
          expectedRowVersion: row?.rowVersion ?? 0,
          payload: { acted_on: '2027-04-15' },
          effectiveOn: '2027-04-15' as CivilDate,
          decidedBy: { kind: 'slot', slot: SLOT, bindingId: randomUUID() },
          recordedBy: world.staff,
        },
        signal,
        at('2027-04-15'),
      ),
    )
    expect(moved.ok ? null : moved.error).toBe('forbidden')
  })
})
