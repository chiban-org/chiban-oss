import { describe, expect, it } from 'vitest'
import type { CitationWithDue, FinalOrderRow } from '@/db/schema'
import { finalOrderDocumentInput } from '@/features/citations/citationPdf'
import type { DocumentFrame } from '@/features/pdf/frame'
import { XX_CITATION_RULE } from '@/test/packs/xx/citation'

const citation = {
  number: 'CT-2027-0001',
  fineCents: null,
  uncontestedFineCents: 5000,
  contestedMaxCents: 25000,
  responseDue: { due: '2027-03-12' },
  issuedOn: '2027-03-05',
  issuedAtMinute: 840,
  offenseOn: '2027-03-04',
  offenseAtMinute: 570,
} as unknown as CitationWithDue

function remedyText(order: Partial<FinalOrderRow>): string | null | undefined {
  const input = finalOrderDocumentInput({
    citation,
    order: {
      kind: 'hearing_upheld',
      enteredOn: '2027-04-13',
      findings: 'Cars were parked in the front yard.',
      fineCents: 20000,
      remedyText: 'Move the cars off the front yard',
      remedyDueOn: '2027-05-01',
      fineIfNotRemediedCents: null,
      ...order,
    } as FinalOrderRow,
    rule: XX_CITATION_RULE,
    boardName: 'Vellmora Code Board',
    frame: {} as DocumentFrame,
  })
  return input.context.values['finalOrder.remedy']
}

describe('the remedy on a written final order', () => {
  it('states the fine imposed if the remedy is not done in time', () => {
    expect(remedyText({ fineIfNotRemediedCents: 10000 })).toBe(
      'Move the cars off the front yard. If this is not done by May 1, 2027, the board imposes a further fine of $100.00.',
    )
  })

  it('states only the remedy when no further fine is ordered', () => {
    expect(remedyText({})).toBe('Move the cars off the front yard')
  })
})
