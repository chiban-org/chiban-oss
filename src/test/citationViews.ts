import type { CitationStage } from '@/features/citations/citationStage'
import { XX_CITATION_LIFECYCLES } from '@/test/packs/xx/citationLifecycle'

const STAGE_OF_STATE: Readonly<Record<string, CitationStage>> = {
  issued: 'awaiting_response',
  hearing_requested: 'awaiting_hearing',
  paid: 'paid',
  final_order: 'final_order',
  withdrawn: 'withdrawn',
}

export function stagedView<T extends { citation: { status?: unknown } }>(
  view: T,
): T & { stage: CitationStage; label: string; panel: null } {
  const state = String(view.citation.status)
  const stage = STAGE_OF_STATE[state] ?? 'awaiting_response'
  const label = XX_CITATION_LIFECYCLES[0]?.states.find((s) => s.key === state)?.label ?? state
  return { ...view, stage, label, panel: null }
}
