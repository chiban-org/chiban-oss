import type { Page } from '@playwright/test'
import { demoTitle, expectConfirmation, openApplication } from '../applications/support'
import { type E2eDb, expect, fillDate, test } from '../fixtures/test'

const CARPORT = demoTitle('Carport issued last month')
const SUSPENDED = 'Suspended by appeal (RSA 676:6)'
const RESOLUTION_COPY = "Record the appeal outcome on the permit's Appeals panel."
const EXERCISE_RULE = 'town.bp.expiration'
const EXERCISE_LABEL = 'Building permit exercise-by date'
const HELD_DAYS = 20
const MS_PER_DAY = 86_400_000

function shiftedDay(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10)
}

function longDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date(`${isoDate}T00:00:00Z`))
}

async function exerciseDue(db: E2eDb, applicationId: string): Promise<string> {
  const row = await db.one<{ due: string }>(
    "select current_due::text as due from clocks where case_kind = 'application' and case_id = $1 and rule_key = $2",
    [applicationId, EXERCISE_RULE],
  )
  return row.due
}

function headerStatus(page: Page) {
  return page.locator('main > header span[data-status]')
}

test.describe('an appeal of an issued NH building permit', () => {
  test.use({ role: 'staff' })

  test('suspends the permit by the appeal, points the appeal case to the Appeals panel, and tolls the exercise date when upheld', async ({
    page,
    db,
  }) => {
    const applicationId = await openApplication(page, db, CARPORT)
    const appeals = page.getByRole('region', { name: 'Appeals' })
    await expect(headerStatus(page)).toHaveText('Issued')
    await expect(appeals.getByText('No appeal has been filed.')).toBeVisible()
    const dueBefore = await exerciseDue(db, applicationId)

    await appeals.locator('summary').filter({ hasText: 'Record an appeal' }).click()
    const filedOn = appeals.getByLabel('Filed on')
    const today = await filedOn.inputValue()
    await appeals.getByLabel('Appellant').fill('Abutter at 18 Birch Hollow Road')
    await fillDate(filedOn, shiftedDay(today, -HELD_DAYS))
    await appeals.getByRole('button', { name: 'Record appeal' }).click()
    await expectConfirmation(page, 'Appeal recorded. The permit is suspended.')

    await expect(headerStatus(page)).toHaveText(SUSPENDED)
    const caseLink = appeals.getByRole('link', { name: 'Open the appeal' })
    await expect(caseLink).toBeVisible()

    await caseLink.click()
    await expect(page).toHaveURL(/\/staff\/appeals\/[0-9a-f-]{36}$/)
    await expect(page.getByText(RESOLUTION_COPY).first()).toBeVisible()

    await openApplication(page, db, CARPORT)
    const panel = page.getByRole('region', { name: 'Appeals' })
    await panel.locator('summary').filter({ hasText: 'Resolve the appeal' }).click()
    await panel.getByLabel('Outcome').selectOption({ label: 'Permit upheld' })
    await expect(panel.getByLabel('Resolved on')).toHaveValue(today)
    await panel.getByRole('button', { name: 'Resolve appeal' }).click()
    await expectConfirmation(page, 'Appeal resolved.')

    await expect(headerStatus(page)).toHaveText('Issued')
    const dueAfter = shiftedDay(dueBefore, HELD_DAYS)
    await expect.poll(() => exerciseDue(db, applicationId)).toBe(dueAfter)
    await page.reload()
    await expect(page.getByRole('article', { name: EXERCISE_LABEL })).toContainText(
      longDate(dueAfter),
    )
  })
})
