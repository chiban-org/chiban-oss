import { describe, expect, it } from 'vitest'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { buildTownCalendar } from '@/features/clocks/townCalendar'
import { withPackForTest } from '@/features/packs/registry'
import { clocksFor } from '@/features/workflow/previewClocks'
import type { CivilDate } from '@/types/civilDate'
import { KY_PACK } from './index'

const d = (s: string) => s as CivilDate
const LEAD_KEY = 'ky.boa.appeal_publication_lead'

function previewLeadDue(closedOn: string | null): CivilDate | undefined {
  const calendar = buildTownCalendar(
    KY_PACK,
    closedOn === null
      ? []
      : [{ kind: 'one_off', closedOn: d(closedOn), reason: 'Town hall repairs', removedOn: null }],
  )
  const body = {
    classification: 'ky.boa_admin_appeal',
    bindings: [],
  } as unknown as ApplicationTypeBody
  const byState = withPackForTest(KY_PACK, () =>
    clocksFor(
      body,
      { classification: null, dwellingUnits: null, afterTheFact: false },
      { received: d('2027-02-15'), accepted: d('2027-02-15'), meeting: d('2027-03-19') },
      calendar,
    ),
  )
  return [...byState.values()].flat().find((c) => c.ruleKey === LEAD_KEY)?.due
}

describe('the workflow preview of the Kentucky publication lead', () => {
  it('keeps the 2027-03-12 publication cutoff when only the town office closes that day', () => {
    expect(previewLeadDue('2027-03-12')).toBe('2027-03-12')
  })

  it('shows the same cutoff with no closure', () => {
    expect(previewLeadDue(null)).toBe('2027-03-12')
  })
})
