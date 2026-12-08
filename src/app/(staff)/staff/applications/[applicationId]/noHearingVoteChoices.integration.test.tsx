import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadApplicationHearingsPanel } from '@/features/hearings/applicationPanel'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeTestDb, type TestDb } from '@/test/db'
import { XX_VOTE_CHOICES_PACK } from '@/test/packs/xx/vocabulary/votesChoicesPack'
import { setupVotesWorld, votesCase } from '@/test/packs/xx/vocabulary/votesWorld'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => '/staff/applications',
}))

const { NoHearingDecision } = await import('./noHearingDecision')

let handle: TestDb

afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('the decision form for a vote without a hearing', () => {
  it('offers no majority and names the votes the decide move needs', async () => {
    handle = await makeTestDb()
    const world = await setupVotesWorld(handle.db, XX_VOTE_CHOICES_PACK)
    const applicationId = await votesCase(world)
    const panel = await loadApplicationHearingsPanel(
      handle.db,
      world.staff,
      applicationId,
      new AbortController().signal,
    )
    expect(panel?.noHearing?.vote).toEqual({
      noMajority: true,
      votesNeeded: '2 of every 3 members',
      directedConditions: [],
    })
    const html = renderToStaticMarkup(
      <NoHearingDecision applicationId={applicationId} form={panel?.noHearing ?? never()} />,
    )
    expect(html).toContain('value="no_majority">No majority</option>')
    expect(html).toContain('This vote needs 2 of every 3 members.')
  })
})

function never(): never {
  throw new Error('the panel offers no decision form without a hearing')
}
