import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it } from 'vitest'
import { DecisionNoticePanel } from '@/app/(staff)/staff/applications/[applicationId]/decisionNoticePanel'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  clockedApp,
  DAY_AFTER,
  DUE,
  handle,
  NOW,
  setupRefusalWorld,
  signal,
  sweep,
  world,
} from '@/test/operationOfLawFixtures'
import {
  withOperationOfLaw,
  XX_AUTOMATIC_CONSEQUENCE,
  XX_AUTOMATIC_KEY,
} from '@/test/packs/xx/operationOfLaw'

setupRefusalWorld()

beforeEach(() => {
  setActivePackForTest(
    withOperationOfLaw(
      { [XX_AUTOMATIC_KEY]: XX_AUTOMATIC_CONSEQUENCE },
      { [XX_AUTOMATIC_KEY]: ['decided', 'issued'] },
    ),
  )
})

const staffView = async (applicationId: string, now: Date = NOW) =>
  await getStaffApplicationView(handle.db, world.staff, applicationId, now, signal)

describe('a refusal satisfied by the decision that shows its outcome', () => {
  it('has no notice panel before it fires', async () => {
    const { applicationId } = await clockedApp()
    const view = await staffView(applicationId, new Date('2027-03-10T15:00:00Z'))
    expect(view?.decisionNotice).toBeNull()
  })

  it('shows staff the refusal date and citation once it fires, with no notice to record', async () => {
    const { applicationId } = await clockedApp()
    expect((await sweep(DAY_AFTER)).fired).toEqual([applicationId])
    const view = await staffView(applicationId)
    expect(view?.decisionNotice).toEqual({
      required: false,
      dueOn: DUE,
      mailedOn: null,
      refusedOn: DAY_AFTER,
      finalOn: null,
      citation: 'Vellmora Permit Act 4',
    })
    if (view === null) throw new Error('missing staff view')
    const html = renderToStaticMarkup(<DecisionNoticePanel view={view} documents={[]} />)
    expect(html).toContain('<h2>Outcome by operation of law</h2>')
    expect(html).toContain('Refused by operation of law on')
    expect(html).toContain('(Vellmora Permit Act 4).')
    expect(html).not.toContain('Written decision notice')
    expect(html).not.toContain('File the notice')
  })
})
