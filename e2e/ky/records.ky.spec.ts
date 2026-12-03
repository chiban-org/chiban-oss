import { expect, test } from '../fixtures/test'
import { expectNoOtherStateTerms, signInAs, TOWN } from './support'

test('the records custodian sees the open records request with its residency statement', async ({
  page,
}) => {
  await signInAs(page, 'records')
  await page.goto('/staff/records/requests')
  await expect(page.getByRole('heading', { name: 'Open Records requests' })).toBeVisible()
  await expectNoOtherStateTerms(page)

  await page.getByRole('link', { name: /^ORR-/ }).first().click()
  await expect(page).toHaveURL(/\/staff\/records\/requests\/[0-9a-f-]{36}$/)
  const keyFacts = page.getByRole('region', { name: 'Key facts' })
  await expect(
    keyFacts
      .locator('dl > div')
      .filter({ has: page.getByRole('term').filter({ hasText: /^Residency statement$/ }) })
      .getByRole('definition'),
  ).toHaveText('An individual residing in Kentucky')
  await expectNoOtherStateTerms(page)
})

test('the public request form asks for the residency statement', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText(TOWN).first()).toBeVisible()
  await page.goto('/records/request')
  await expect(page.getByRole('heading', { name: 'Ask for town records' })).toBeVisible()
  await expect(page.getByLabel(/^Which of these describes you/)).toContainText(
    'An individual residing in Kentucky',
  )
  await expectNoOtherStateTerms(page)
})
