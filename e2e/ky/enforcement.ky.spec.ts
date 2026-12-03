import { expect, test } from '../fixtures/test'
import { expectNoOtherStateTerms, signInAs } from './support'

const TALL_GRASS_CASE = '9 Mill Creek Road'

test('the tall grass case shows the citation and the final order by default with no appeal window', async ({
  page,
  db,
}) => {
  const found = await db.one<{ id: string }>(
    'select id from enforcement_cases where location_text = $1',
    [TALL_GRASS_CASE],
  )
  const order = await db.one<{ kind: string; appeal_waived: boolean; appeal_due: string | null }>(
    `select o.kind, o.appeal_waived, o.appeal_due::text as appeal_due
     from citation_final_orders o join citations c on c.id = o.citation_id
     where c.case_id = $1`,
    [found.id],
  )
  expect(order).toEqual({ kind: 'default_no_response', appeal_waived: true, appeal_due: null })
  await signInAs(page, 'official')
  await page.goto('/staff/enforcement')
  await expect(page.getByText(TALL_GRASS_CASE).first()).toBeVisible()
  await expectNoOtherStateTerms(page)

  await page.goto(`/staff/enforcement/${found.id}`)
  await expect(page.getByRole('heading', { name: 'Citation' }).first()).toBeVisible()
  await expect(page.getByText('Final order').first()).toBeVisible()
  await expect(page.getByText('District Court')).toHaveCount(0)
  await expect(page.getByText('Appeal window')).toHaveCount(0)
  await expectNoOtherStateTerms(page)
})
