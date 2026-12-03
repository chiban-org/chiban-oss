import { KY_MAP_AMENDMENT_PLAN } from '@packs/ky/scenarios/mapAmendmentCases'
import type { ScenarioRecipient, ScenarioValues } from '@/features/packs/schema'
import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'
import type { CivilDate } from '@/types/civilDate'

export interface MapAmendmentPlan {
  readonly typeKey: string
  readonly receivedOn: CivilDate
  readonly values: ScenarioValues
  readonly completedOn: CivilDate
  readonly crossStreets: string
  readonly geographicDescription: string
  readonly recipients: readonly ScenarioRecipient[]
  readonly determinations: readonly { readonly key: string; readonly answer: string }[]
  readonly legislativeBody: {
    readonly kind: string
    readonly name: string
    readonly shortName: string
  }
  readonly hearingOn: CivilDate
  readonly noticesProvedOn: CivilDate
  readonly condition: { readonly code: string; readonly text: string; readonly precedent: boolean }
  readonly transmittedOn: CivilDate
  readonly adopted: { readonly label: string; readonly votedOn: CivilDate }
  readonly finalByLaw: { readonly label: string; readonly dailyRunOn: CivilDate }
  readonly forwarded: {
    readonly label: string
    readonly forwardedOn: CivilDate
    readonly dailyRunOn: CivilDate
  }
}

export const MAP_AMENDMENT_PLANS = perPack<MapAmendmentPlan>('MAP_AMENDMENT_PLANS', [
  ['ky', KY_MAP_AMENDMENT_PLAN],
  ['nh', NOT_APPLICABLE],
  ['me', NOT_APPLICABLE],
  ['xx', NOT_APPLICABLE],
])
