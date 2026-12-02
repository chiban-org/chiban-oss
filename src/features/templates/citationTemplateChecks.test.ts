import { describe, expect, it } from 'vitest'
import { doc, fields, locked, section } from '@/features/templates/doc/build'
import { checkTemplate } from '@/features/templates/templateChecks'
import type { TemplateBody } from '@/features/templates/templateSchema'

const docTemplate = (
  kind: TemplateBody['kind'],
  content: ReturnType<typeof doc>,
): TemplateBody => ({
  key: 'k',
  label: 'Citation',
  kind,
  format: 'doc',
  doc: content,
})

describe('required contents of citation documents', () => {
  it('refuses a citation without the facts, the ordinance section and the procedure', () => {
    const thin = doc(
      fields([
        ['Issued', 'citation.issuedAt'],
        ['To', 'citation.violatorName'],
        ['Address', 'citation.violatorAddress'],
        ['Offense', 'citation.offenseAt'],
        ['Officer', 'citation.officerName'],
      ]),
      section('citation.fines'),
      locked('citation.waiver'),
    )
    expect(checkTemplate(docTemplate('citation', thin))).toEqual({
      missingRequired: ['citation.ordinanceSection', 'citation.facts', 'citation.procedure'],
    })
  })

  it('refuses a final order without its findings or the date it was issued', () => {
    const thin = doc(
      fields([
        ['Outcome', 'finalOrder.outcome'],
        ['Fine', 'finalOrder.fine'],
        ['Remedy', 'finalOrder.remedy'],
      ]),
      locked('finalOrder.appealText'),
    )
    expect(checkTemplate(docTemplate('citation_final_order', thin))).toEqual({
      missingRequired: ['finalOrder.enteredOn', 'finalOrder.findings'],
    })
  })
})
