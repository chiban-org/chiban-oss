import type { ApplicationContext } from '@/features/applications/context'
import { loadPack } from '@/features/packs/loadPack'
import type { BoardKind, ProceedingClassification } from '@/features/packs/schema'

export function legislativeBoardKindOf(
  classification: ProceedingClassification | undefined,
): BoardKind | null {
  return classification?.legislativeBoardKind ?? null
}

export function legislativeBoardOf(app: ApplicationContext): BoardKind | null {
  return legislativeBoardKindOf(
    loadPack().classifications.find((c) => c.key === app.typeBody.classification),
  )
}

export function packHasLegislativeBody(): boolean {
  return loadPack().classifications.some((c) => legislativeBoardKindOf(c) !== null)
}
