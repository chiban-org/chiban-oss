import { ME_PACK } from '@packs/me'
import { NH_PACK } from '@packs/nh'
import { describe, expect, it } from 'vitest'
import type { CaseDetail } from '@/features/enforcement/caseDetail'
import { withPackForTest } from '@/features/packs/registry'
import { caseStageInput } from './caseStageInput'
import { caseStages } from './stageStrip'
import type { CaseWorkPlan } from './workPlanTypes'

const PLAN = { state: 'resolved', category: 'decided', stayed: false, due: null } as Pick<
  CaseWorkPlan,
  'state' | 'category' | 'stayed' | 'due'
>

function detailWith(court: {
  outcomes?: string[]
  civilActions?: number
}): Pick<CaseDetail, 'findings' | 'orders' | 'referrals' | 'remedies'> {
  return {
    findings: [{ id: 'f1', status: 'corrected' }],
    orders: [],
    referrals: [{ row: {}, outcomes: (court.outcomes ?? []).map((kind) => ({ kind })) }],
    remedies: {
      holdOffered: false,
      civilOffered: true,
      holds: [],
      permits: [],
      civilActions: Array.from({ length: court.civilActions ?? 0 }, () => ({})),
    },
  } as unknown as Pick<CaseDetail, 'findings' | 'orders' | 'referrals' | 'remedies'>
}

function labels(detail: ReturnType<typeof detailWith>): string[] {
  return caseStages(caseStageInput(detail, PLAN)).map((s) => s.label)
}

describe('the stage strip of a resolved case with no order', () => {
  it('keeps In court once counsel recorded a court outcome', () => {
    withPackForTest(ME_PACK, () => {
      expect(labels(detailWith({ outcomes: ['judgment_for_town'] }))).toContain('In court')
    })
  })

  it('keeps In court once a civil action was filed', () => {
    withPackForTest(ME_PACK, () => {
      expect(labels(detailWith({ civilActions: 1 }))).toContain('In court')
    })
  })

  it('leaves In court out when nothing went to court', () => {
    withPackForTest(ME_PACK, () => {
      expect(labels(detailWith({ outcomes: ['settled'] }))).not.toContain('In court')
    })
  })

  it('reads only order court steps where an order is possible', () => {
    withPackForTest(NH_PACK, () => {
      expect(labels(detailWith({ outcomes: ['judgment_for_town'] }))).not.toContain('In court')
    })
  })
})

function withdrawnOnly(): Pick<CaseDetail, 'findings' | 'orders' | 'referrals' | 'remedies'> {
  return {
    findings: [{ id: 'f1', status: 'withdrawn' }],
    orders: [],
    referrals: [],
    remedies: null,
  } as unknown as Pick<CaseDetail, 'findings' | 'orders' | 'referrals' | 'remedies'>
}

function stripOf(status: string, category: string): string[] {
  const plan = { state: status, category, stayed: false, due: null } as Pick<
    CaseWorkPlan,
    'state' | 'category' | 'stayed' | 'due'
  >
  return caseStages(caseStageInput(withdrawnOnly(), plan)).map((s) => `${s.label} ${s.status}`)
}

describe('the stage strip of a case whose only finding was withdrawn', () => {
  it('shows No violation found as current once the case is cleared', () => {
    withPackForTest(NH_PACK, () => {
      expect(stripOf('no_violation', 'decided')).toEqual([
        'Received done',
        'Under investigation done',
        'No violation found current',
      ])
    })
  })

  it('closes after no violation with every stage done', () => {
    withPackForTest(NH_PACK, () => {
      expect(stripOf('closed', 'closed_other')).toEqual([
        'Received done',
        'Under investigation done',
        'No violation found done',
        'Closed done',
      ])
    })
  })

  it('keeps Resolved as current when the case was resolved after the notice went out', () => {
    withPackForTest(NH_PACK, () => {
      expect(stripOf('resolved', 'decided')).toContain('Resolved current')
    })
  })
})
