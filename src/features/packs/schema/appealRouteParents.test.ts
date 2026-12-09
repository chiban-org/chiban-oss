import { describe, expect, it } from 'vitest'
import { PROVISION_KINDS } from '@/db/schema/enforcementOrders'
import {
  APPEAL_FINDING_KINDS,
  AppealRouteSchema,
  appealRouteIssues,
} from '@/features/packs/schema/appealRoutes'
import { XX_APPEAL_MANIFEST, XX_ROUTE } from '@/test/packs/xx/phaseFourFields'

const ISSUANCE = {
  ...XX_ROUTE,
  key: 'xx.issuance_appeal',
  from: { transitions: ['issue'] },
  node: null,
}

const NOTICE = {
  ...ISSUANCE,
  key: 'xx.notice_appeal',
  linkKind: 'xx.notice_appeal_of',
  from: { transitions: ['send_notice'] },
}

const issuesOf = (route: unknown) => appealRouteIssues([route], XX_APPEAL_MANIFEST)

describe('the parent a route serves', () => {
  it('accepts parent lifecycles the pack declares', () =>
    expect(issuesOf({ ...ISSUANCE, parentLifecycles: ['xx.permit'] })).toEqual([]))

  it('refuses a parent lifecycle no lifecycle declares', () =>
    expect(issuesOf({ ...ISSUANCE, parentLifecycles: ['xx.nowhere'] })).toContain(
      'appealRoute xx.issuance_appeal: parentLifecycles names xx.nowhere, which no lifecycle declares',
    ))

  it('accepts finding kinds on a route to an enforcement case', () =>
    expect(issuesOf({ ...NOTICE, findingKinds: ['building_code'] })).toEqual([]))

  it('refuses finding kinds on a route that does not run to an enforcement case', () =>
    expect(issuesOf({ ...ISSUANCE, findingKinds: ['building_code'] })).toContain(
      'appealRoute xx.issuance_appeal: findingKinds needs a link kind to an enforcement case',
    ))

  it('does not parse a finding kind that is not a provision kind', () =>
    expect(AppealRouteSchema.safeParse({ ...NOTICE, findingKinds: ['fire_code'] }).success).toBe(
      false,
    ))

  it('names the same finding kinds as the findings table', () =>
    expect([...APPEAL_FINDING_KINDS]).toEqual([...PROVISION_KINDS]))
})

describe('a route from a move that counts from the notice receipt', () => {
  it('needs its opening move to declare the receipt date field', () =>
    expect(issuesOf({ ...ISSUANCE, windowStartsFrom: 'appellant_notice_receipt' })).toContain(
      'appealRoute xx.issuance_appeal: windowStartsFrom needs file to declare notice_received_on',
    ))
})
