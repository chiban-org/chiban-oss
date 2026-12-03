import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { packById, withPackForTest } from '@/features/packs/registry'
import type { RostersView } from '@/features/rosters/rosterView'
import { RegionalSection } from './OtherSections'

function viewWith(local: RostersView['localContacts']): RostersView {
  return {
    regionalContacts: [{ role: 'Regional planning commission', lines: [] }],
    localContacts: local,
    canEditSettings: false,
  } as unknown as RostersView
}

const textOf = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

describe('the regional contacts tab', () => {
  it('lists local officials in their own group', () => {
    const html = withPackForTest(packById('ky'), () =>
      renderToStaticMarkup(
        <RegionalSection
          view={viewWith([
            { role: 'Administrative official', lines: ['Robin Vale, 1 Town Hall Way'] },
          ])}
        />,
      ),
    )
    expect(textOf(html)).toContain(
      'Local officials Chiban sends notice to each of these whenever a notice names them. Administrative official Robin Vale, 1 Town Hall Way',
    )
  })

  it('shows no local officials group without one', () => {
    const html = withPackForTest(packById('me'), () =>
      renderToStaticMarkup(<RegionalSection view={viewWith([])} />),
    )
    expect(html).not.toContain('Local officials')
  })
})
