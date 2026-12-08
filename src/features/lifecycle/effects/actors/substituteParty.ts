import { EFFECT_PARAMS } from '@/features/lifecycle/vocabulary/links/keys'
import { err, ok } from '@/types/result'
import type { EffectDef } from '../types'

export type SubstitutePartyError = 'no_party_named'

export const SUBSTITUTE_PARTY: EffectDef = {
  paramsSchema: EFFECT_PARAMS.substitute_party,
  apply(_tx, ctx) {
    const name = ctx.payload.new_party_name
    return Promise.resolve(
      typeof name === 'string' && name.trim() !== '' ? ok(undefined) : err('no_party_named'),
    )
  },
}
