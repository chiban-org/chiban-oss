import type { ApplicationContext } from '@/features/applications/context'
import { boardBehaviour } from '@/features/boards/boardFunctions'
import { boardOfApplication } from '@/features/boards/boardOf'
import { loadPack } from '@/features/packs/loadPack'
import type { ProceedingClassification } from '@/features/packs/schema'

export type Acceptance = 'board_vote' | 'staff'
export type BoardAcceptanceStep = Acceptance | 'hearing_opens'

export function acceptanceOf(classification: ProceedingClassification | undefined): Acceptance {
  return classification?.acceptance ?? 'board_vote'
}

export function boardAcceptanceStep(app: ApplicationContext): BoardAcceptanceStep | null {
  const kind = boardOfApplication(app)
  if (kind === null) return null
  const classification = loadPack().classifications.find(
    (c) => c.key === app.typeBody.classification,
  )
  if (acceptanceOf(classification) === 'staff') return 'staff'
  return boardBehaviour(kind).acceptanceBeforeHearing ? 'board_vote' : 'hearing_opens'
}
