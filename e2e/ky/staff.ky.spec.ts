import { expect, test } from '../fixtures/test'
import { expectKentuckyDatabase, expectNoOtherStateTerms, signInAs, TOWN } from './support'

const LARKSPUR_PARCEL = '33 Larkspur Lane'
const SINGLE_FAMILY_OPTION = 'The city or county issues single-family dwelling permits by ordinance'

test.describe('the Larkhaven staff area', () => {
  test('runs on the Kentucky database', () => {
    expectKentuckyDatabase()
  })

  test('a clerk signs in and lands on the staff home of the Kentucky city', async ({ page }) => {
    await signInAs(page, 'staff')
    await expect(page.getByText(TOWN).first()).toBeAttached()
    await page.goto('/staff/parcels?q=Larkspur')
    await expect(page.getByText(LARKSPUR_PARCEL).first()).toBeVisible()
    await expectNoOtherStateTerms(page)
  })

  test('the local options page shows single-family permits turned on', async ({ page }) => {
    await signInAs(page, 'admin')
    await page.goto('/staff/settings/local_options/default')
    await expect(page.getByLabel(SINGLE_FAMILY_OPTION)).toBeChecked()
    await expectNoOtherStateTerms(page)
  })
})
