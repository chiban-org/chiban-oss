import { expect, test } from '../fixtures/test'
import { expectNoOtherStateTerms, signInAs, storyApplicationId } from './support'

function longDate(civil: string): string {
  return new Date(`${civil}T12:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

const CONDITIONAL_USE = 'Conditional use for a day care at 18 Main Street'

test('the boards page lists the commission, the board of adjustment and the code enforcement board with meetings, and the council with none', async ({
  page,
}) => {
  await signInAs(page, 'admin')
  await page.goto('/staff/settings/boards')
  await expect(page.getByRole('heading', { name: 'Boards', level: 1 })).toBeVisible()
  for (const name of [
    'Larkhaven Planning Commission',
    'Larkhaven Board of Adjustment',
    'Larkhaven Code Enforcement Board',
  ]) {
    const row = page.getByRole('row').filter({ hasText: name })
    await expect(row).toBeVisible()
    await expect(row.getByText('None scheduled')).toHaveCount(0)
  }
  const council = page.getByRole('row').filter({ hasText: 'Larkhaven City Council' })
  await expect(council).toBeVisible()
  await expect(council.getByText('None scheduled')).toBeVisible()
  await expectNoOtherStateTerms(page)
})

test('the conditional use shows its annual review clock', async ({ page, db }) => {
  const id = await storyApplicationId(db, CONDITIONAL_USE)
  const review = await db.one<{ due: string; status: string }>(
    "select current_due::text as due, status from clocks where case_kind = 'application' and case_id = $1 and rule_key = 'ky.cup.annual_review'",
    [id],
  )
  expect(review.status).toBe('running')
  await signInAs(page, 'staff')
  await page.goto(`/staff/applications/${id}`)
  await expect(page.getByRole('region', { name: 'Annual permit review' })).toContainText(
    `Next review due ${longDate(review.due)}`,
  )
  await expectNoOtherStateTerms(page)
})
