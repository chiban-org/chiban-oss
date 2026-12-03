import {
  KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT,
  KY_ELECTRICAL_EXCEPTION_DOCUMENT,
  KY_ELECTRICAL_FIELDS,
} from '../electrical'
import { doc, permitStarter, setYourFeeLine } from './permitParts'

export const KY_ELECTRICAL_STARTER = permitStarter({
  id: 'ky.starter.electrical',
  prefix: 'EL',
  slug: 'el',
  label: 'Electrical permit',
  classification: 'ky.electrical',
  payTiming: 'at_intake',
  allowsDirectIssue: true,
  fields: [...KY_ELECTRICAL_FIELDS],
  feeLines: [setYourFeeLine('electrical', 'Electrical permit fee', 'at_intake')],
  conditions: [
    {
      code: 'INSPECTION',
      text: 'Electrical inspection passed',
      blocksIssuance: false,
    },
  ],
  documents: [
    doc('electrical_plan', 'Electrical plan or description of the work'),
    KY_ELECTRICAL_EXCEPTION_DOCUMENT,
    KY_ELECTRICAL_BOND_INSURANCE_DOCUMENT,
  ],
  substeps: [{ state: 'issued', key: 'inspections', label: 'Inspections' }],
  closesOn: 'final_inspection_passed',
})
