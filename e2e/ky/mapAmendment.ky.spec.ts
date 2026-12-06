import { expect, test } from '../fixtures/test'
import { expectNoOtherStateTerms, signInAs, storyApplicationId } from './support'

const BEFORE_COUNCIL = 'Rezoning of 40 Larkspur Lane before the council'
const FINAL_BY_LAW = 'Rezoning of 12 Mill Creek Road final by operation of law'

function longDate(civil: string): string {
  return new Date(`${civil}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

test('the running rezoning shows the City Council deadline and the recommendation', async ({
  page,
  db,
}) => {
  const id = await storyApplicationId(db, BEFORE_COUNCIL)
  const deadline = await db.one<{ due: string; status: string }>(
    "select current_due::text as due, status from clocks where case_kind = 'application' and case_id = $1 and rule_key = 'ky.ma.legislative'",
    [id],
  )
  expect(deadline.status).toBe('running')
  await signInAs(page, 'staff')
  await page.goto(`/staff/applications/${id}`)
  await expect(
    page
      .getByRole('region', { name: 'Deadlines' })
      .getByText(`Legislative body action deadline, ${longDate(deadline.due)}`),
  ).toBeVisible()
  await expect(page.getByText(/^Commission recommendation: Approval/)).toBeVisible()
  await expectNoOtherStateTerms(page)
})

test('the rezoning that became final shows the Circuit Court window from the 90th day', async ({
  page,
  pageAs,
  db,
}) => {
  const id = await storyApplicationId(db, FINAL_BY_LAW)
  const outcome = await db.one<{ legal: string }>(
    "select effective_on::text as legal from case_transitions where case_kind = 'application' and case_id = $1 and transition_key = 'recommendation_final' and superseded_by is null",
    [id],
  )
  const court = await db.one<{ due: string }>(
    "select current_due::text as due from clocks where case_kind = 'application' and case_id = $1 and rule_key = 'ky.appeal.court'",
    [id],
  )
  await signInAs(page, 'staff')
  await page.goto(`/staff/applications/${id}`)
  await expect(page.getByText('became final by operation of law').first()).toBeVisible()
  await expect(page.getByText('Circuit Court appeal of the final action').first()).toBeVisible()
  await expect(page.getByText(longDate(court.due)).first()).toBeVisible()
  await expectNoOtherStateTerms(page)

  const portal = await pageAs('anonymous')
  await portal.goto('/meetings')
  await expect(portal.getByRole('heading', { name: 'Zoning map amendments' })).toBeVisible()
  await expect(
    portal.getByText(`became final by operation of law on ${longDate(outcome.legal)}`),
  ).toBeVisible()
  await expectNoOtherStateTerms(portal)
})
