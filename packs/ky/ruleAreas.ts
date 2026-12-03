import { KY_BOA_APPEAL_RULES } from '@packs/ky/rules/appeals'
import { BOARD_OF_ADJUSTMENT_RULES } from '@packs/ky/rules/boardOfAdjustment'
import { KY_BOA_NOTICE_RULES } from '@packs/ky/rules/boardOfAdjustmentNotices'
import { KY_CITATION_RULES } from '@packs/ky/rules/citations'
import { KY_ENFORCEMENT_RULES } from '@packs/ky/rules/enforcement'
import { KY_FOLLOW_UP_RULES } from '@packs/ky/rules/followUps'
import { KY_MA_CLOCKS } from '@packs/ky/rules/mapAmendment'
import { KY_MA_NOTICE_LEADS, KY_MA_NOTICES } from '@packs/ky/rules/mapAmendmentNotices'
import { KY_PERMIT_REVIEW_RULES } from '@packs/ky/rules/permitReview'
import { KY_PLAT_RULES } from '@packs/ky/rules/plats'
import { RECORDS_RULES } from '@packs/ky/rules/records'
import type { PackRule, RuleArea } from '@/features/packs/schema'

const isAppealWindow = (rule: PackRule) => rule.key.startsWith('ky.appeal.')
const exceptAppeals = (rules: readonly PackRule[]) => rules.filter((r) => !isAppealWindow(r))

export const KY_RULE_AREAS: readonly RuleArea[] = [
  { title: 'Building permits', rules: [] },
  { title: 'Electrical permits', rules: [] },
  {
    title: 'Planning Commission and map amendments',
    rules: exceptAppeals([...KY_MA_CLOCKS, ...KY_MA_NOTICE_LEADS, ...KY_MA_NOTICES]),
  },
  { title: 'Plats', rules: KY_PLAT_RULES },
  {
    title: 'Board of Adjustment',
    rules: exceptAppeals([
      ...BOARD_OF_ADJUSTMENT_RULES,
      ...KY_BOA_NOTICE_RULES,
      ...KY_BOA_APPEAL_RULES,
    ]),
  },
  {
    title: 'Appeals',
    rules: [...KY_BOA_APPEAL_RULES, ...KY_MA_CLOCKS].filter(isAppealWindow),
  },
  { title: 'Enforcement and citations', rules: [...KY_CITATION_RULES, ...KY_ENFORCEMENT_RULES] },
  {
    title: 'Follow-ups (restriction certificates, map updates, annual review)',
    rules: [...KY_FOLLOW_UP_RULES, ...KY_PERMIT_REVIEW_RULES],
  },
  { title: 'Open Records requests', rules: RECORDS_RULES },
]
