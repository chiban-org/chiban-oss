import { doc, fields, heading, locked, section, signature } from '@/features/templates/doc/build'
import type { DocumentKindDef } from '@/features/templates/kinds/kindTypes'
import type { MergeField } from '@/features/templates/mergeFields'

export const CITATION_FIELDS: readonly MergeField[] = [
  'citation.number',
  'citation.issuedAt',
  'citation.violatorName',
  'citation.violatorAddress',
  'citation.offenseAt',
  'citation.ordinanceSection',
  'citation.officerName',
  'citation.uncontestedFine',
  'citation.contestedMaximum',
  'citation.respondBy',
  'citation.property',
  'citation.boardName',
]

const CITATION_OPTIONAL_FIELDS: readonly MergeField[] = [
  'citation.number',
  'citation.uncontestedFine',
  'citation.contestedMaximum',
  'citation.respondBy',
  'citation.property',
  'citation.boardName',
]

export const CITATION_KIND: DocumentKindDef = {
  label: 'Citation',
  title: 'Citation',
  record: 'Code enforcement citation',
  scale: 'document',
  fields: CITATION_FIELDS,
  sections: [
    { name: 'citation.facts', label: 'Facts of the offense' },
    { name: 'citation.fines', label: 'Fines' },
    { name: 'citation.procedure', label: 'How to pay or ask for a hearing' },
  ],
  locked: ['citation.waiver'],
  required: {
    fields: CITATION_FIELDS.filter((f) => !CITATION_OPTIONAL_FIELDS.includes(f)),
    sections: ['citation.facts', 'citation.fines', 'citation.procedure'],
  },
  defaultDoc: doc(
    fields([
      ['Citation number', 'citation.number'],
      ['Issued', 'citation.issuedAt'],
      ['To', 'citation.violatorName'],
      ['Address', 'citation.violatorAddress'],
      ['Date and time of the offense', 'citation.offenseAt'],
      ['Property', 'citation.property'],
      ['Ordinance section', 'citation.ordinanceSection'],
      ['Code enforcement officer', 'citation.officerName'],
    ]),
    heading('Facts of the offense'),
    section('citation.facts'),
    heading('Fines'),
    section('citation.fines'),
    heading('How to pay or ask for a hearing'),
    section('citation.procedure'),
    locked('citation.waiver'),
    signature('code_enforcement_officer'),
  ),
}

export const CITATION_FINAL_ORDER_KIND: DocumentKindDef = {
  label: 'Final order',
  title: 'Final order',
  record: 'Final order on a code enforcement citation',
  scale: 'document',
  fields: [
    'finalOrder.citationNumber',
    'finalOrder.enteredOn',
    'finalOrder.outcome',
    'finalOrder.fine',
    'finalOrder.remedy',
    'finalOrder.remedyDueOn',
    'citation.number',
    'citation.issuedAt',
    'citation.violatorName',
    'citation.violatorAddress',
    'citation.offenseAt',
    'citation.ordinanceSection',
    'citation.boardName',
  ],
  sections: [{ name: 'finalOrder.findings', label: 'Findings of the board' }],
  locked: ['finalOrder.appealText'],
  required: {
    fields: ['finalOrder.enteredOn', 'finalOrder.outcome', 'finalOrder.fine', 'finalOrder.remedy'],
    sections: ['finalOrder.findings'],
  },
  defaultDoc: doc(
    fields([
      ['Citation number', 'finalOrder.citationNumber'],
      ['To', 'citation.violatorName'],
      ['Address', 'citation.violatorAddress'],
      ['Ordinance section', 'citation.ordinanceSection'],
      ['Entered', 'finalOrder.enteredOn'],
      ['Outcome', 'finalOrder.outcome'],
      ['Fine', 'finalOrder.fine'],
      ['Remedy', 'finalOrder.remedy'],
      ['Remedy due', 'finalOrder.remedyDueOn'],
    ]),
    heading('Findings'),
    section('finalOrder.findings'),
    locked('finalOrder.appealText'),
  ),
}
