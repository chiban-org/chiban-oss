import { eq } from 'drizzle-orm'
import { caseTransitions, slotBindings } from '@/db/schema'
import { bindingInForce } from '@/features/slots/caseBindings'
import { consentsOf, PARTY_CONSENTS } from '@/features/slots/partyStep'
import { err, ok } from '@/types/result'
import { EFFECT_PARAMS } from './params'
import type { EffectDef } from './types'

function text(payload: Record<string, unknown>, key: string): string {
  const value = payload[key]
  return typeof value === 'string' ? value.trim() : ''
}

function namesParty(payload: Record<string, unknown>, source: string): boolean {
  if (text(payload, 'party_name') === '') return false
  if (source !== 'agreement') return true
  const given = consentsOf(payload.consents)
  return PARTY_CONSENTS.every((c) => given.includes(c))
}

export const BIND_SLOT: EffectDef = {
  paramsSchema: EFFECT_PARAMS.bind_slot,
  async apply(tx, ctx, params) {
    const slot = params.slot as string
    const source = params.source as 'party_election' | 'agreement'
    const [move] = await tx
      .select({ payload: caseTransitions.payload })
      .from(caseTransitions)
      .where(eq(caseTransitions.id, ctx.transitionId))
    if (move === undefined) return err('no_target')
    const payload = move.payload as Record<string, unknown>
    if (!namesParty(payload, source)) return err('no_party')
    const previous = await bindingInForce(tx, ctx.case, slot, ctx.effectiveOn)
    if (previous !== null) {
      await tx
        .update(slotBindings)
        .set({ endedOn: ctx.effectiveOn })
        .where(eq(slotBindings.id, previous.id))
    }
    await tx.insert(slotBindings).values({
      slotKey: slot,
      caseKind: ctx.case.kind,
      caseId: ctx.case.id,
      source,
      party: {
        name: text(payload, 'party_name'),
        license: text(payload, 'party_license'),
        licensedThrough: text(payload, 'licensed_through'),
        email: text(payload, 'party_email'),
      },
      boundOn: ctx.effectiveOn,
      boundByTransitionId: ctx.transitionId,
      recordedBy: ctx.recordedBy.kind === 'system' ? null : ctx.recordedBy.userId,
    })
    return ok(undefined)
  },
}
