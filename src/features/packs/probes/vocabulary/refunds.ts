import type { FeeComputation } from '@/features/fees/computeFees'
import type { AssessedLine } from '@/features/ledger/lineTotals'
import { findEscrowKind, lowBalanceCents } from '@/features/money/escrow'
import { escrowInterestCents } from '@/features/money/escrowCloseOut'
import { payeeAnyoneFor } from '@/features/money/payables'
import { refundCents } from '@/features/money/refundAmount'
import { rulesWhen } from '@/features/money/refundTriggers'
import { lowered, namesClock, refundRuleIn, ruleLines } from '@/features/money/settleRefund'
import {
  type EscrowKind,
  EscrowKindSchema,
  type PayableKindRule,
  PayableKindRuleSchema,
  type RefundRule,
  RefundRuleSchema,
} from '@/features/packs/schema/vocabulary/refunds'
import { type FieldProbe, probe } from '../probe'

const RULE: RefundRule = {
  key: 'xx.probe_refund',
  label: 'Probe refund',
  clocks: ['xx.probe_clock'],
  lines: ['application'],
  amount: { percent: 5000 },
  when: 'met_late',
  citation: { label: 'Vellmora Permit Act 30', url: 'https://laws.example/vellmora/permit-act' },
}

const LINE: AssessedLine = {
  stage: 'at_intake',
  feeCode: 'application',
  label: 'Application fee',
  feeAssessmentId: 'probe',
  assessedCents: 10000,
}

const COMPUTATION: FeeComputation = {
  lines: [
    {
      code: 'application',
      label: 'Application fee',
      due: 'at_intake',
      amount: { value: 10000, source: 'pack_rule', replaced: null },
      explanation: [],
    },
  ],
  totalCents: 10000,
  complete: true,
}

function ruleProbe(
  mutate: (rule: RefundRule) => RefundRule,
  observe: (rule: RefundRule) => unknown,
): FieldProbe {
  return probe<RefundRule>({ base: () => RULE, mutate, observe })
}

const PAYABLE_KIND: PayableKindRule = {
  kind: 'penalty',
  payeeAnyone: true,
  citation: { label: 'Vellmora Permit Act 32', url: 'https://laws.example/vellmora/permit-act' },
}

function payableKindProbes(): Record<string, FieldProbe> {
  return {
    'payable_kind.payeeAnyone': probe<PayableKindRule>({
      base: () => PAYABLE_KIND,
      mutate: ({ payeeAnyone: _dropped, ...k }) => k,
      observe: (k) => payeeAnyoneFor([k], 'penalty'),
    }),
  }
}

const ESCROW: EscrowKind = {
  key: 'xx.probe_escrow',
  label: 'Probe escrow',
  lowBalanceBps: 3000,
  holdKind: 'xx.probe_hold',
  interest: { minBalanceCents: 100000, bpsPerYear: 100 },
  citation: { label: 'Vellmora Fee Act 5', url: 'https://laws.example/vellmora/fee-act' },
}

function escrowProbe(
  mutate: (kind: EscrowKind) => EscrowKind,
  observe: (kind: EscrowKind) => unknown,
): FieldProbe {
  return probe<EscrowKind>({ base: () => ESCROW, mutate, observe })
}

const interestOn = (k: EscrowKind) => escrowInterestCents(k, 250000, 365)

function escrowProbes(): Record<string, FieldProbe> {
  return {
    'escrow_kind.key': escrowProbe(
      (k) => ({ ...k, key: 'xx.renamed_escrow' }),
      (k) => findEscrowKind([k], ESCROW.key) !== undefined,
    ),
    'escrow_kind.lowBalanceBps': escrowProbe(
      (k) => ({ ...k, lowBalanceBps: 2000 }),
      (k) => lowBalanceCents(k, 600000),
    ),
    'escrow_kind.interest.minBalanceCents': escrowProbe(
      (k) => ({ ...k, interest: { bpsPerYear: 100, minBalanceCents: 300000 } }),
      interestOn,
    ),
    'escrow_kind.interest.bpsPerYear': escrowProbe(
      (k) => ({ ...k, interest: { minBalanceCents: 100000, bpsPerYear: 200 } }),
      interestOn,
    ),
  }
}

export function probes(): Record<string, FieldProbe> {
  return {
    ...payableKindProbes(),
    ...escrowProbes(),
    'refund.key': ruleProbe(
      (r) => ({ ...r, key: 'xx.renamed_refund' }),
      (r) => refundRuleIn([r], RULE.key) !== undefined,
    ),
    'refund.label': ruleProbe(
      (r) => ({ ...r, label: 'Renamed refund' }),
      (r) => lowered(COMPUTATION, [{ line: LINE, cents: 5000 }], r.label).lines[0]?.explanation,
    ),
    'refund.clocks': ruleProbe(
      (r) => ({ ...r, clocks: ['xx.other_clock'] }),
      (r) => namesClock(r, 'xx.probe_clock'),
    ),
    'refund.lines': ruleProbe(
      (r) => ({ ...r, lines: ['other_line'] }),
      (r) => ruleLines([LINE], r).length,
    ),
    'refund.amount': ruleProbe(
      (r) => ({ ...r, amount: { flatCents: 1500 } }),
      (r) => refundCents(r.amount, { feeCents: 10000, lateUnits: [3] }),
    ),
    'refund.when': ruleProbe(
      (r) => ({ ...r, when: 'elapsed_while_open' }),
      (r) => rulesWhen([r], 'met_late').length,
    ),
  }
}

export const KIND_SCHEMAS = {
  refund: RefundRuleSchema,
  payable_kind: PayableKindRuleSchema,
  escrow_kind: EscrowKindSchema,
}
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'refund.citation.label',
  'refund.citation.url',
  'payable_kind.citation.label',
  'payable_kind.citation.url',
  'escrow_kind.label',
  'escrow_kind.citation.label',
  'escrow_kind.citation.url',
]
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = ['escrow_kind.holdKind']
