import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/links/keys'
import type { LinkKind } from '@/features/packs/schema'
import type { EffectDef } from '../types'

export type DecideParentError = 'parent_not_decidable'

export function decidesParent(kind: Pick<LinkKind, 'decidesParent'> | null): boolean {
  return kind?.decidesParent === true
}

export const DECIDE_PARENT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.decide_parent,
  async apply(tx, ctx, params) {
    const { decideParent } = await import('./decideParentMove')
    return await decideParent(tx, ctx, params)
  },
}
