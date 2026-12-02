import type { PdfBlock } from '@/features/pdf/renderPdf'
import { residencyRule } from '@/features/rtk/residency'

export function residencyDenialBlocks(request: { denialReason: string | null }): PdfBlock[] {
  const rule = residencyRule()
  if (request.denialReason !== 'not_a_resident' || rule === null) return []
  return [
    {
      kind: 'paragraph',
      text: `Denied because the request did not state that the requester is a resident (${rule.citation}).`,
    },
  ]
}
