import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { caseIssuesDirectly, type DirectIssueCase } from '@/features/workflow/directIssue'
import { XX_PACK } from '@/test/packs/xx'
import { XX_MA_TYPE } from '@/test/packs/xx/mapAmendmentRules'
import { XX_DIRECT_ISSUE_SWITCH, XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'

const PACK = XX_PACK.manifest

function pinnedTrade(flag: boolean, switchOn: boolean | undefined): DirectIssueCase {
  return {
    typeBody: {
      ...XX_MA_TYPE,
      classification: 'xx.trade_permit',
      workflow: {
        ...XX_MA_TYPE.workflow,
        allowsDirectIssue: flag,
        switches: switchOn === undefined ? {} : { [XX_DIRECT_ISSUE_SWITCH]: switchOn },
      },
    },
    lifecycleKey: XX_PERMIT_KEY,
    lifecycleVersion: 1,
  }
}

describe('whether a case issues directly', () => {
  it('follows the switch on, whatever the old flag says', () =>
    expect(caseIssuesDirectly(pinnedTrade(false, true), PACK)).toBe(true))

  it('follows the switch off, whatever the old flag says', () =>
    expect(caseIssuesDirectly(pinnedTrade(true, false), PACK)).toBe(false))

  it('reads the pack default when the type sets no value', () =>
    expect(caseIssuesDirectly(pinnedTrade(true, undefined), PACK)).toBe(false))

  it('is false on a lifecycle without a direct issue switch', () =>
    expect(
      caseIssuesDirectly(
        { ...pinnedTrade(true, true), lifecycleKey: 'nh.zba', lifecycleVersion: 1 },
        packById('nh').manifest,
      ),
    ).toBe(false))
})
