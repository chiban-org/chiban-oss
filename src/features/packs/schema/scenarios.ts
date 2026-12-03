import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { CoreState } from '@/features/applications/states'
import type { CivilDate } from '@/types/civilDate'
import type { CitableProvisionKind } from './enforcement'
import type { LocalOptionValues } from './localOptions'
import type { StartEvent } from './rules'

export type ScenarioValues = Readonly<Record<string, string | number | boolean>>
export type ScenarioTypeSource =
  | { readonly starterId: string }
  | { readonly body: ApplicationTypeBody }
export interface ScenarioType {
  readonly key: string
  readonly source: ScenarioTypeSource
}
export interface ScenarioConfig {
  readonly kind: string
  readonly key: string
  readonly body: unknown
}
export interface ScenarioDetermination {
  readonly key: string
  readonly answer: string
  readonly supplierKey: string | null
}
export interface ScenarioRecipient {
  readonly name: string
  readonly roles: readonly string[]
}
export interface ScenarioBoardCase {
  readonly label: string
  readonly typeKey: string
  readonly receivedOn: CivilDate
  readonly values: ScenarioValues
  readonly determinations: readonly ScenarioDetermination[]
  readonly recipients: readonly ScenarioRecipient[]
  readonly acceptanceOn: CivilDate | null
  readonly hearing: {
    readonly meetingOn: CivilDate
    readonly kind: 'submission_and_hearing' | 'public_hearing'
  }
}
export interface ScenarioDecisionCase {
  readonly label: string
  readonly board: ScenarioBoardCase
  readonly outcome: 'approved' | 'denied'
  readonly significant: boolean | null
  readonly finalMunicipalApproval: boolean
  readonly filedOn: CivilDate | null
  readonly noticeProvedOn?: CivilDate
}
export interface ScenarioDecisionFacts {
  readonly outcome?: string
  readonly decisionFiledLate?: boolean
  readonly finalReviewBoard?: string
}
export interface ScenarioRunOutCase {
  readonly label: string
  readonly typeKey: string
  readonly state: CoreState
  readonly event: StartEvent
  readonly startOn: CivilDate
  readonly determinations: readonly ScenarioDetermination[]
  readonly decisionFacts: ScenarioDecisionFacts
  readonly localOptions?: LocalOptionValues
}
export type ScenarioProcedure =
  | { readonly kind: 'order'; readonly judgment: boolean }
  | { readonly kind: 'cure'; readonly ruleKey: string }
  | { readonly kind: 'citation'; readonly branch: 'default' | 'hearing_upheld' }
export type OrderProvisionKind = 'zoning_ordinance' | 'building_code'
export interface ScenarioOrderCase {
  readonly label: string
  readonly provisionKind: OrderProvisionKind
  readonly procedure: Exclude<ScenarioProcedure, { kind: 'citation' }>
  readonly planDates: readonly CivilDate[]
}
export interface ScenarioCitationCase {
  readonly label: string
  readonly provisionKind: CitableProvisionKind
  readonly procedure: Extract<ScenarioProcedure, { kind: 'citation' }>
  readonly planDates: readonly CivilDate[]
}
export type ScenarioEnforcementCase = ScenarioOrderCase | ScenarioCitationCase
export type ProvisionKindOfCase = ScenarioEnforcementCase['provisionKind']
export interface ScenarioBoardName {
  readonly kind: string
  readonly name: string
  readonly shortName: string
}
export interface PackScenarios {
  readonly packId: string
  readonly world: {
    readonly buildingType: { readonly classification: string; readonly bindings: readonly string[] }
    readonly boardClassificationKey: string
    readonly meetingDates: readonly CivilDate[]
    readonly configs: readonly ScenarioConfig[]
    readonly townName: string
    readonly boardNames: readonly ScenarioBoardName[]
  }
  readonly types: readonly ScenarioType[]
  readonly intake: {
    readonly typeKey: string
    readonly values: ScenarioValues
    readonly startDates: readonly CivilDate[]
  }
  readonly notices: readonly ScenarioBoardCase[]
  readonly decisions: readonly ScenarioDecisionCase[]
  readonly permit: {
    readonly typeKey: string
    readonly values: ScenarioValues
    readonly receivedOn: CivilDate
    readonly decidedOn: CivilDate
  }
  readonly runOut: readonly ScenarioRunOutCase[]
  readonly windowsShownBy: {
    readonly decisions: readonly string[]
    readonly permit: readonly string[]
  }
  readonly enforcement: readonly ScenarioEnforcementCase[]
  readonly records: {
    readonly receivedOn: CivilDate
    readonly secondReceivedOn: CivilDate
    readonly respondedOn: CivilDate
    readonly statedDate: CivilDate
    readonly inspection?: { readonly place: string; readonly time: string }
  }
}
