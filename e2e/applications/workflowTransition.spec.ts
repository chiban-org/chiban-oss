import { type E2eDb, expect, test } from '../fixtures/test'
import {
  demoTitle,
  expectConfirmation,
  openApplication,
  openMoreActions,
  seededNumber,
} from './support'

interface StateRow {
  state: string
  completed_date: string | null
}

const stateOf = (db: E2eDb, id: string) =>
  db.one<StateRow>('select state, completed_date from applications where id = $1', [id])

test.describe('moving an application through its workflow', () => {
  test.describe('as the clerk', () => {
    test.use({ role: 'staff' })

    test('records the completeness finding on a submitted electrical permit and keeps it submitted', async ({
      page,
      db,
    }) => {
      const id = await openApplication(page, db, demoTitle('Subpanel for the barn'))
      const move = page.getByRole('region', { name: 'Find complete' })
      await move.getByRole('button', { name: 'Mark complete' }).click()

      await expectConfirmation(page, 'Marked complete. The decision clock is running.')
      const row = await stateOf(db, id)
      expect(row.state).toBe('submitted')
      expect(row.completed_date).not.toBeNull()
    })

    test('withdrawing asks first, keeps the application when declined, and withdraws when confirmed', async ({
      page,
      db,
    }) => {
      const id = await openApplication(page, db, demoTitle('Brookside setback variance'))
      await expect(page.getByRole('region', { name: 'Withdraw' })).toContainText(
        'Record this under More actions.',
      )
      await openMoreActions(page)
      const trigger = page.getByRole('button', { name: 'Withdraw the application' })
      await trigger.click()

      const number = await seededNumber(db, demoTitle('Brookside setback variance'))
      const dialog = page.getByRole('dialog', { name: `Withdraw ${number}?` })
      await expect(dialog).toContainText('This ends the application. It cannot be undone.')
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toHaveCount(0)
      expect((await stateOf(db, id)).state).toBe('submitted')

      await trigger.click()
      await dialog.getByRole('button', { name: 'Withdraw the application' }).click()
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
          name: /^(Record: .+|Mark complete|Start the review|Issue the permit|Withdraw the application)$/,
        }),
      ).toHaveCount(0)
      await expect(page.getByText('More actions', { exact: true })).toHaveCount(0)
    })
  })
})
