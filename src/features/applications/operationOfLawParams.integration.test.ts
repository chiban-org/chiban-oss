import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { appealNodes } from '@/db/schema'
import { setActivePackForTest } from '@/features/packs/registry'
import { getPortalApplicationView } from '@/features/portal/portalView'
import {
  appOf,
  clockedApp,
  clockOf,
  DAY_AFTER,
  handle,
  issue,
  setupRefusalWorld,
  signal,
  sweep,
  world,
} from '@/test/operationOfLawFixtures'
import { withOperationOfLaw, XX_AUTOMATIC_CONSEQUENCE } from '@/test/packs/xx/operationOfLaw'

setupRefusalWorld()

describe('operation-of-law parameters', () => {
  it('with showsOutcomeAndAppeal off, fires the refusal without an appeal node or the portal label', async () => {
    setActivePackForTest(
      withOperationOfLaw({
        'xx.bp.decision': { ...XX_AUTOMATIC_CONSEQUENCE, showsOutcomeAndAppeal: false },
      }),
    )
    const { applicationId } = await clockedApp()
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
    expect((await appOf(applicationId))?.state).toBe('denied')
    expect(
      await handle.db
        .select()
        .from(appealNodes)
        .where(eq(appealNodes.applicationId, applicationId)),
    ).toEqual([])
    const portal = await getPortalApplicationView(handle.db, world.applicant, applicationId, signal)
    expect(portal.ok && portal.value.stateLabel).toBe('Denied')
  })

  it('with satisfiedBy decision, issuing meets the clock and nothing fires or is owed', async () => {
    setActivePackForTest(
      withOperationOfLaw(
        { 'xx.bp.decision': XX_AUTOMATIC_CONSEQUENCE },
        { 'xx.bp.decision': ['decided', 'issued'] },
      ),
    )
    const { applicationId } = await clockedApp('under_review')
    await issue(applicationId)
    expect((await clockOf(applicationId))?.status).toBe('met')
    expect(await sweep(DAY_AFTER)).toEqual({ fired: [], noticeOverdue: [] })
  })

  it('with satisfiedBy decision, an open clock on a decided application is never owed a notice', async () => {
    setActivePackForTest(
      withOperationOfLaw(
        { 'xx.bp.decision': XX_AUTOMATIC_CONSEQUENCE },
        { 'xx.bp.decision': ['decided', 'issued'] },
      ),
    )
    const { applicationId } = await clockedApp('decided')
    expect(await sweep(DAY_AFTER)).toEqual({ fired: [], noticeOverdue: [] })
    expect((await appOf(applicationId))?.state).toBe('decided')
  })
})
