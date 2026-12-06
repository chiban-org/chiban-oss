import { registerGate } from '@/features/gates/registry'
import { latestLicenseCheck } from './latestLicenseCheck'
import {
  applicationLicenseNumber,
  LICENSE_GATE_KEY,
  licenseCheckApplies,
  licenseGateOutcome,
} from './licenseRules'
import { gateAcceptedLicenseTypes } from './packLicenses'

registerGate({
  key: LICENSE_GATE_KEY,
  label: 'State license active',
  kind: 'administrative',
  appliesTo: ['active'],
  boundBy: null,
  relevantTo: (app) =>
    licenseCheckApplies({ classification: app.typeBody.classification, values: app.values }),
  evaluate: async (tx, app) =>
    licenseGateOutcome(
      await latestLicenseCheck(tx, app.id),
      applicationLicenseNumber(app.values),
      gateAcceptedLicenseTypes(),
    ),
})
