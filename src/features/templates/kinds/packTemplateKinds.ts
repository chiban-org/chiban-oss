import { packCitationRule } from '@/features/citations/citationRule'
import { TEMPLATE_KINDS, type TemplateKind } from '@/features/templates/templateSchema'

const CITATION_KINDS: readonly TemplateKind[] = ['citation']

export function templateKindsForPack(): TemplateKind[] {
  if (packCitationRule() !== null) return [...TEMPLATE_KINDS]
  return TEMPLATE_KINDS.filter((kind) => !CITATION_KINDS.includes(kind))
}
