import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import type { Db } from '@/db/client'
import { makeApplication } from '@/test/applicationFixtures'
import { setupKyFollowUps } from '@/test/kyFollowUpFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import { commissionMeeting, recommendedCase } from '@/test/packSuite/mapAmendments'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

export interface RunnerAmongCoreWorld {
  world: SuiteWorld
  ma: string
  bp: string
  variance: string
  coreDraft: string
  pinnedDraft: string
}

export async function setupRunnerAmongCore(db: Db): Promise<RunnerAmongCoreWorld> {
  const world = await setupKyFollowUps(db)
  const now = atSuiteTime('2027-03-02' as CivilDate)
  const made = async (patch: { state?: string }, typeKey: string) =>
    (await makeApplication(db, world, patch, now, typeKey)).applicationId
  const pinnedDraft = await made({}, 'MA')
  const coreDraft = await made({}, 'BP')
  const bp = await made({ state: 'under_review' }, 'BP')
  const variance = await made({ state: 'decided' }, 'VAR')
  const meetingId = await commissionMeeting(db, world, KY_MAP_AMENDMENT_PLAN.hearingOn)
  const ma = await recommendedCase(db, world, KY_MAP_AMENDMENT_PLAN, meetingId)
  return { world, ma, bp, variance, coreDraft, pinnedDraft }
}
