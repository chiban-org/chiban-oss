import { type E2eDb, expect, test } from '../fixtures/test'
import { demoTitle, expectConfirmation, openApplication } from './support'

interface StateRow {
  state: string
}

const stateOf = (db: E2eDb, id: string) =>
  db.one<StateRow>('select state from applications where id = $1', [id])

test.describe('moving an application through its workflow', () => {
  test.describe('as the clerk', () => {
    test.use({ role: 'staff' })

    test('records the completeness finding on a submitted electrical permit and stores the new state', async ({
      page,
      db,
    }) => {
      const id = await openApplication(page, db, demoTitle('Subpanel for the barn'))
      const move = page.getByRole('region', { name: 'Find complete' })
      await move.getByRole('button', { name: 'Mark complete' }).click()

      await expect.poll(async () => (await stateOf(db, id)).state).toBe('under_review')
    })

    test('withdraws an application from its withdraw move and stores the new state', async ({
      page,
      db,
    }) => {
      const id = await openApplication(page, db, demoTitle('Brookside setback variance'))
      const move = page.getByRole('region', { name: 'Withdraw' })
      await move.getByRole('button', { name: 'Record: Withdraw' }).click()

      await expectConfirmation(page, 'Withdraw recorded.')
      expect((await stateOf(db, id)).state).toBe('withdrawn')
    })

    test('lists what blocks the decision and refuses it while it is blocked', async ({
      page,
      db,
    }) => {
      const id = await openApplication(page, db, demoTitle('Addition under review'))
      const blockers = page.getByRole('list', { name: 'Before the decision' })
      await expect(blockers).toContainText('Reviews signed off')
      await expect(blockers).toContainText('No reviewer is assigned.')
      const decide = page.getByRole('region', { name: 'Decide' })
      await expect(decide).toContainText('No reviewer is assigned.')
      await decide.getByRole('button', { name: 'Approve the application' }).click()
      await page
        .getByRole('dialog', { name: /^Approve .+\?$/ })
        .getByRole('button', { name: 'Approve the application' })
        .click()
      await expect(decide.getByRole('status').first()).toContainText('No reviewer is assigned.')
      expect((await stateOf(db, id)).state).toBe('under_review')
    })
  })

  test.describe('as the inspector', () => {
    test.use({ role: 'inspector' })

    test('sees no move buttons on a submitted permit', async ({ page, db }) => {
      await openApplication(page, db, demoTitle('Panel upgrade with documents'))
      await expect(
        page.getByRole('button', {
          name: /^(Start the review|Issue the permit|Withdraw the application)$/,
        }),
      ).toHaveCount(0)
      await expect(page.getByText('More actions', { exact: true })).toHaveCount(0)
    })
  })
})
