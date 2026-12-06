import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications, boardDecisions } from '@/db/schema'
import type { ScenarioDecisionCase } from '@/features/packs/schema'
import type { ActionResult } from '@/server/actionRunner'
import { heldBoardCase } from '@/test/packSuite/boardFlow'
import { atSuiteTime } from '@/test/packSuite/clock'
import { SUITE_PACKS, type SuitePack } from '@/test/packSuite/suitePacks'
import { type SuiteWorld, suiteWorld } from '@/test/packSuite/world'
import type { ActionHarness } from '@/test/testHarness/actions'

type RecordAction = (form: FormData) => Promise<ActionResult>

export interface BoardTally {
  motion: string
  ballots: string[]
}

const MOTION_TO_APPROVE = 'Move to approve the variance as presented.'
const MOTION_TO_DENY = 'Move to deny the variance.'

export const DEFEATED_MOTION_TO_APPROVE: BoardTally = {
  motion: MOTION_TO_APPROVE,
  ballots: ['Avery Stone: for', 'Robin Vale: against', 'Morgan Reed: against'],
}
export const TIED_MOTION_TO_APPROVE: BoardTally = {
  motion: MOTION_TO_APPROVE,
  ballots: ['Avery Stone: for', 'Robin Vale: against'],
}
export const CARRIED_MOTION_TO_DENY: BoardTally = {
  motion: MOTION_TO_DENY,
  ballots: ['Avery Stone: for', 'Robin Vale: for', 'Morgan Reed: against'],
}

function suiteOf(id: string): SuitePack {
  const suite = SUITE_PACKS.find((s) => s.id === id)
  if (suite === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no suite pack ${id}`)
  return suite
}

function deniedCaseOf(suite: SuitePack): ScenarioDecisionCase {
  const found = suite.scenarios.decisions.find((c) => c.outcome === 'denied')
  if (found === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `no denied decision case in ${suite.id}`)
  }
  return found
}

export function describeBoardDenials(
  id: string,
  h: ActionHarness,
  record: RecordAction,
  extraDenials: readonly string[] = [],
): void {
  const suite = suiteOf(id)
  const c = deniedCaseOf(suite)
  let world: SuiteWorld

  beforeAll(async () => {
    world = await suiteWorld(h.db, suite)
  }, 120_000)

  async function deny(tally: BoardTally, outcome = 'denied') {
    const held = await heldBoardCase(h.db, world, c)
    atSuiteTime(held.heldOn)
    h.signIn(world.staff)
    const result = await record(
      h.form({
        applicationId: held.applicationId,
        hearingId: held.hearingId,
        votedOn: held.heldOn,
        outcome,
        motion: tally.motion,
        votes: tally.ballots.join('\n'),
        findings: 'The hardship criterion is not met.',
        reasons: 'The applicant showed no hardship unique to the parcel.',
        significant: '',
      }),
    )
    const [row] = await h.db
      .select({ state: applications.state })
      .from(applications)
      .where(eq(applications.id, held.applicationId))
    const decisions = await h.db
      .select({ outcome: boardDecisions.outcome })
      .from(boardDecisions)
      .where(eq(boardDecisions.applicationId, held.applicationId))
    return { result, state: row?.state, decisions: decisions.map((d) => d.outcome) }
  }

  describe(`a ${id} board denial recorded through the decision form`, () => {
    it('records a denial when a motion to deny carries', async () => {
      expect(await deny(CARRIED_MOTION_TO_DENY)).toMatchObject({
        result: { ok: true },
        state: 'denied',
        decisions: ['denied'],
      })
    }, 120_000)

    it('records a denial when a motion to approve is defeated', async () => {
      expect(await deny(DEFEATED_MOTION_TO_APPROVE)).toMatchObject({
        result: { ok: true },
        state: 'denied',
        decisions: ['denied'],
      })
    }, 120_000)

    it('records a denial when a motion to approve fails on a tie', async () => {
      expect(await deny(TIED_MOTION_TO_APPROVE)).toMatchObject({
        result: { ok: true },
        state: 'denied',
        decisions: ['denied'],
      })
    }, 120_000)

    it.each(extraDenials)('records %s when the motion to grant is defeated', async (outcome) => {
      expect(await deny(DEFEATED_MOTION_TO_APPROVE, outcome)).toMatchObject({
        result: { ok: true },
        state: 'denied',
        decisions: [outcome],
      })
    }, 120_000)
  })
}
