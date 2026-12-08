import { AppError, ErrorIds } from '@/constants/errorIds'
import { loadPack, type Pack } from '@/features/packs/loadPack'
import type { Lifecycle, LinkKind } from '@/features/packs/schema'
import { shapeOf } from '@/features/packs/schema/linkKindFields'

export function inspectionLifecycleOf(pack: Pack = loadPack()): Lifecycle {
  const declared = (pack.lifecycles ?? []).filter((l) => l.caseKind === 'inspection')
  const key = declared[0]?.key
  const latest = declared
    .filter((l) => l.key === key)
    .reduce<Lifecycle | null>(
      (best, l) => (best === null || l.version > best.version ? l : best),
      null,
    )
  if (latest === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection lifecycle')
  }
  return latest
}

export function inspectionLinkKindOf(pack: Pack = loadPack()): LinkKind {
  const kind = (pack.linkKinds ?? []).find(
    (k) => shapeOf(k) === 'child' && k.from === 'inspection' && k.to === 'application',
  )
  if (kind === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The pack declares no inspection link')
  }
  return kind
}

export function inspectionPin(): { lifecycleKey: string; lifecycleVersion: number } {
  const lifecycle = inspectionLifecycleOf()
  return { lifecycleKey: lifecycle.key, lifecycleVersion: lifecycle.version }
}
