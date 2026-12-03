import { type ProofMethod, proofMethodLabelWith } from '@/features/notices/proofMethods'
import { loadPack } from '@/features/packs/loadPack'
import type { NoticeRequirementRule } from '@/features/packs/schema'

type LabelledRule = Pick<NoticeRequirementRule, 'proofMethodLabels'>
type ProofLabels = Partial<Record<ProofMethod, string>>

export function proofLabelOf(rule: LabelledRule | undefined, method: string): string {
  return proofMethodLabelWith(rule?.proofMethodLabels, method)
}

export function proofLabelOverrides(rules: readonly LabelledRule[]): ProofLabels {
  return rules.reduce<ProofLabels>((labels, r) => ({ ...r.proofMethodLabels, ...labels }), {})
}

export function packNoticeRule(key: string, version: number): NoticeRequirementRule | undefined {
  const rule = loadPack().rules.find((r) => r.key === key && r.version === version)
  return rule?.kind === 'notice_requirement' ? rule : undefined
}
