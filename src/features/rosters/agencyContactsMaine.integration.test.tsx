import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RegionalContactsEditor } from '@/components/config/RegionalContactsEditor'
import { PackTextProvider } from '@/components/PackTextProvider'
import { getRegionalContacts } from '@/features/boards/regionalContacts'
import { editorAgencies } from '@/features/config/editorContext'
import { NEUTRAL_PACK_TEXT } from '@/features/packs/neutralPackText'
import { packById, withPackForTest } from '@/features/packs/registry'
import { contactLines } from '@/features/rosters/rosterView'
import { type BoardWorld, setupBoardWorld } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'

const signal = new AbortController().signal
let handle: TestDb
let world: BoardWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
})
afterEach(async () => {
  await handle.drop()
})

const MIGRATED_BODY = {
  key: 'default',
  commission: null,
  municipalities: [],
  agencies: {
    nh_des: {
      name: 'NH Department of Environmental Services',
      mailingAddress: '1 Example Way, Alder Valley NH 03999',
    },
  },
}

describe('a contacts body migrated from an NH town, read under the Maine pack', () => {
  it('renders the editor and the roster with the Maine slot empty and saves again', async () => {
    await saveAndPublish(handle.db, world.admin, 'regional_contacts', 'default', MIGRATED_BODY)
    const stored = await getRegionalContacts(handle.db, signal)
    const { rosterRows, editor } = withPackForTest(packById('me'), () => ({
      rosterRows: contactLines(stored),
      editor: renderToStaticMarkup(
        <PackTextProvider value={NEUTRAL_PACK_TEXT}>
          <RegionalContactsEditor
            body={stored}
            agencies={editorAgencies()}
            onChange={() => undefined}
          />
        </PackTextProvider>,
      ),
    }))
    expect(rosterRows.at(-1)).toEqual({ role: 'Maine DEP', lines: [] })
    expect(editor).toContain('Maine Department of Environmental Protection')
    expect(editor).not.toContain('NH Department of Environmental Services')
    await expect(
      saveAndPublish(handle.db, world.admin, 'regional_contacts', 'default', stored),
    ).resolves.toEqual(expect.any(String))
  })
})
