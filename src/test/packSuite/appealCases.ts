import { ME_SUBDIVISION_SOURCE_WATER_CASE } from '@packs/me/scenarios/boardCases'
import type { ScenarioDecisionCase } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

const date = (iso: string): CivilDate => iso as CivilDate

export type AppealStep =
  | {
      readonly stage: string
      readonly kind: 'rehearing_motion' | 'rehearing_outcome' | 'court_petition'
      readonly parent: 'decision' | 'previous'
      readonly on: CivilDate
      readonly outcome: string | null
    }
  | { readonly stage: string; readonly kind: 'written_decision_filed'; readonly on: CivilDate }

export interface AppealFilingCase {
  readonly label: string
  readonly decision: {
    readonly label: string
    readonly finalMunicipalApproval: boolean | null
  }
  readonly thenApprovedLast: ScenarioDecisionCase | null
  readonly appellantName: string
  readonly steps: readonly AppealStep[]
}

const motion = (on: string, word: 'reconsideration' | 'rehearing'): AppealStep => ({
  stage: `After the motion for ${word} is filed`,
  kind: 'rehearing_motion',
  parent: 'decision',
  on: date(on),
  outcome: null,
})

const outcome = (on: string, result: string, stage: string): AppealStep => ({
  stage,
  kind: 'rehearing_outcome',
  parent: 'previous',
  on: date(on),
  outcome: result,
})

const petition = (on: string, parent: 'decision' | 'previous', stage: string): AppealStep => ({
  stage,
  kind: 'court_petition',
  parent,
  on: date(on),
  outcome: null,
})

const SUBDIVISION_APPROVED_LAST: ScenarioDecisionCase = {
  label: 'subdivision approved last',
  board: {
    ...ME_SUBDIVISION_SOURCE_WATER_CASE,
    hearing: { meetingOn: date('2027-04-28'), kind: 'public_hearing' },
  },
  outcome: 'approved',
  significant: false,
  finalMunicipalApproval: true,
  filedOn: null,
}

const ME_VARIANCE_BEFORE_PLANNING_BOARD = {
  label: 'variance approved as last approval',
  finalMunicipalApproval: false,
}

const reconsideredOnPlanningLast = (result: 'granted' | 'denied'): AppealFilingCase => ({
  label: `reconsideration ${result} on a project the planning board approved last`,
  decision: ME_VARIANCE_BEFORE_PLANNING_BOARD,
  thenApprovedLast: SUBDIVISION_APPROVED_LAST,
  appellantName: 'Fernhollow Lake Association',
  steps: [
    motion('2027-04-20', 'reconsideration'),
    outcome('2027-05-05', result, 'After the board votes on reconsideration'),
    petition('2027-05-25', 'previous', 'After a court petition filed on May 25'),
  ],
})

const rehearingAfterDenial = (
  result: 'granted' | 'denied',
  steps: readonly AppealStep[],
): AppealFilingCase => ({
  label: `rehearing ${result} after a denied variance`,
  decision: { label: 'variance denied', finalMunicipalApproval: null },
  thenApprovedLast: null,
  appellantName: 'Alder Pond Shore Association',
  steps: [
    motion('2027-04-20', 'rehearing'),
    outcome('2027-05-05', result, 'After the board votes on rehearing'),
    ...steps,
  ],
})

const kyCourtPetition = (on: string): AppealFilingCase => ({
  label: `court petition on ${on} after an approved variance`,
  decision: { label: 'variance approved', finalMunicipalApproval: null },
  thenApprovedLast: null,
  appellantName: 'Alder Pond Shore Association',
  steps: [petition(on, 'decision', `After a court petition filed on ${on}`)],
})

export const APPEAL_FILING_CASES = perPack<readonly AppealFilingCase[]>('APPEAL_FILING_CASES', [
  [
    'me',
    [
      reconsideredOnPlanningLast('granted'),
      reconsideredOnPlanningLast('denied'),
      {
        label: 'significant denial before and after the written decision is filed',
        decision: {
          label: 'subdivision denied, significant, filed 2027-04-20',
          finalMunicipalApproval: null,
        },
        thenApprovedLast: null,
        appellantName: 'Fernhollow Lake Association',
        steps: [
          {
            stage: 'After the written decision is filed',
            kind: 'written_decision_filed',
            on: date('2027-04-20'),
          },
          petition('2027-05-25', 'decision', 'After a court petition filed on May 25'),
        ],
      },
    ],
  ],
  [
    'nh',
    [
      rehearingAfterDenial('granted', []),
      rehearingAfterDenial('denied', [
        petition('2027-06-10', 'previous', 'After a court petition filed on June 10'),
      ]),
    ],
  ],
  ['xx', NOT_APPLICABLE],
  ['ky', [kyCourtPetition('2027-07-05'), kyCourtPetition('2027-07-06')]],
])
