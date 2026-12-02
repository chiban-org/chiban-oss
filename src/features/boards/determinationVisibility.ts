import type { BoardPanelData } from '@/features/boards/panelData'

export interface DeterminationVisibility {
  readonly regional: boolean
  readonly waterBodies: boolean
}

export function determinationVisibility(
  data: Pick<BoardPanelData, 'regional' | 'determinations'>,
): DeterminationVisibility | null {
  const shown = { regional: data.regional.applies, waterBodies: data.determinations.length > 0 }
  return shown.regional || shown.waterBodies ? shown : null
}
