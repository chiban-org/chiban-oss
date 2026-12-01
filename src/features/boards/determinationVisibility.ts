import type { BoardPanelData } from '@/features/boards/panelData'

export interface DeterminationVisibility {
  readonly regional: boolean
  readonly waterBodies: boolean
}

export function determinationVisibility(
  data: Pick<BoardPanelData, 'regional' | 'des'>,
): DeterminationVisibility | null {
  const shown = { regional: data.regional.applies, waterBodies: data.des.applies }
  return shown.regional || shown.waterBodies ? shown : null
}
