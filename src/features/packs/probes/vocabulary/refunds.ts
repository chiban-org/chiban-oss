import type { FeeComputation } from '@/features/fees/computeFees'
import type { AssessedLine } from '@/features/ledger/lineTotals'
import { refundCents } from '@/features/money/refundAmount'
import { rulesWhen } from '@/features/money/refundTriggers'
import { lowered, namesClock, refundRuleIn, ruleLines } from '@/features/money/settleRefund'
import { type RefundRule, RefundRuleSchema } from '@/features/packs/schema/vocabulary/refunds'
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

export function probes(): Record<string, FieldProbe> {
  return {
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

export const KIND_SCHEMAS = { refund: RefundRuleSchema }
export const FIELDS_WITHOUT_CONSUMER: readonly string[] = [
  'refund.citation.label',
  'refund.citation.url',
]
export const FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = []
