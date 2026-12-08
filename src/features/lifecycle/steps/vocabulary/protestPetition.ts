import { z } from 'zod'
import {
  PROTEST_OUTCOMES,
  STEP_PARAMS,
  WHOLE_BPS,
} from '@/features/lifecycle/vocabulary/votes/keys'
import { civilDateField, dateField, outcomeField, refsOf, textField, uuidSchema } from '../fields'
import type { StepAction } from '../params'
import type { StepTypeDef } from '../types'

export interface ProtestParams {
  measure: 'area' | 'owners'
  thresholdBps: number
}

interface Signer {
  parcel: string
  bps: number
}

const LINE = /^(\S+)\s*\|\s*(\d+)$/

function lines(text: string): string[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
}

export function signerLines(text: string): Signer[] | null {
  const signers: Signer[] = []
  for (const line of lines(text)) {
    const match = LINE.exec(line)
    const parcel = match?.[1]
    const bps = Number(match?.[2])
    if (parcel === undefined || !Number.isInteger(bps) || bps < 1 || bps > WHOLE_BPS) return null
    signers.push({ parcel, bps })
  }
  return signers
}

export function signersProblem(text: string): string | null {
  const signers = signerLines(text)
  if (signers === null || signers.length === 0) return 'signer_line_malformed'
  const parcels = signers.map((s) => s.parcel.toLowerCase())
  const repeated = signers.find((s, i) => parcels.indexOf(s.parcel.toLowerCase()) !== i)
  if (repeated !== undefined) return `duplicate_signer:${repeated.parcel}`
  const total = signers.reduce((sum, s) => sum + s.bps, 0)
  return total > WHOLE_BPS ? 'signer_shares_exceed_whole' : null
}

export function protestOutcome(
  params: ProtestParams,
  signers: string,
): (typeof PROTEST_OUTCOMES)[number] {
  const total = (signerLines(signers) ?? []).reduce((sum, s) => sum + s.bps, 0)
  return total >= params.thresholdBps ? 'valid' : 'insufficient'
}

function paramsOf(params: StepAction): ProtestParams {
  return {
    measure: params.measure === 'owners' ? 'owners' : 'area',
    thresholdBps: typeof params.thresholdBps === 'number' ? params.thresholdBps : WHOLE_BPS,
  }
}

export const PROTEST_PETITION: StepTypeDef = {
  paramsSchema: STEP_PARAMS.protest_petition,
  payloadSchema: () =>
    z.strictObject({
      filed_on: civilDateField,
      outcome: z.enum(PROTEST_OUTCOMES),
      signers: z.string().trim().min(1),
      document_id: uuidSchema,
    }),
  outcomes: () => PROTEST_OUTCOMES,
  capability: 'application.manage',
  fields: () => [
    dateField('filed_on', 'Date filed'),
    outcomeField(PROTEST_OUTCOMES),
    {
      key: 'signers',
      label: 'Signers',
      type: 'textarea',
      required: true,
      help: 'One line per parcel: the parcel ID, a bar, then its share in basis points, like "P-12 | 1200".',
    },
    textField('document_id', 'Petition document', true),
  ],
  dateKey: 'filed_on',
  refs: (payload) => refsOf(payload, 'documentIds', 'document_id'),
  problem: (_tx, ctx, payload) => {
    const signers = String(payload.signers)
    const problem = signersProblem(signers)
    if (problem !== null) return Promise.resolve(problem)
    const expected = protestOutcome(paramsOf(ctx.transition.action), signers)
    return Promise.resolve(payload.outcome === expected ? null : 'protest_outcome_mismatch')
  },
}
