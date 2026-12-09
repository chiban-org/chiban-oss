import type { StarterBundle } from '@/features/packs/schema'
import { ATTESTATION_TEXT } from '@/features/packs/schema'

export const XX_YAML_STARTER: StarterBundle = {
  id: 'xx.starter.building',
  version: 1,
  applicationType: {
    key: 'BP',
    label: 'Building permit',
    prefix: 'BP',
    classification: 'xx.building_permit',
    formKey: 'bp-form',
    feeScheduleKey: 'bp-fees',
    conditionLibraryKey: 'bp-conditions',
    checklistKeys: ['bp-final'],
    templateKeys: ['bp-permit'],
    payTiming: 'at_approval',
    attestationText: ATTESTATION_TEXT,
    bindings: ['xx.bp.decision'],
    workflow: {
      reviewRequired: true,
      substeps: [{ state: 'issued', key: 'inspections', label: 'Inspections' }],
      closesOn: 'final_inspection_passed',
    },
    documents: [{ key: 'site_plan', label: 'Site plan', stage: 'to_file', waivable: false }],
  },
  form: {
    key: 'bp-form',
    label: 'Building permit application',
    fields: [
      { key: 'description', label: 'Description of the work', type: 'textarea', required: true },
    ],
  },
  feeSchedule: {
    key: 'bp-fees',
    lines: [
      {
        code: 'permit',
        label: 'Vellmora building permit fee',
        expr: { op: 'flat', cents: 15000 },
        due: 'at_approval',
      },
      {
        code: 'surcharge',
        label: 'Vellmora inspection surcharge',
        expr: { op: 'percent_of', codes: ['permit'], basisPoints: 1000 },
        due: 'at_approval',
        shares: [
          { payer: 'owner', basisPoints: 2500 },
          { payer: 'contractor', basisPoints: 7500 },
        ],
      },
    ],
  },
  conditionLibrary: {
    key: 'bp-conditions',
    conditions: [{ code: 'SETBACK', text: 'Setbacks confirmed on site', blocksIssuance: true }],
  },
  checklists: [
    {
      key: 'bp-final',
      inspectionType: 'final',
      label: 'Final building inspection',
      final: true,
      items: [{ key: 'egress', label: 'Egress windows open', required: true }],
    },
  ],
  templates: [
    {
      key: 'bp-permit',
      label: 'Vellmora building permit',
      kind: 'permit',
      body: 'This building permit is issued under the Vellmora Permit Act.',
    },
  ],
}
