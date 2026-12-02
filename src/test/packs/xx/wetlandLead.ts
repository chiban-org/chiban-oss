import { AppError, ErrorIds } from '@/constants/errorIds'
import type {
  ClockRule,
  PackRule,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const WETLAND_KEY = 'xx.wetland_buffer'
export const LEAD_KEY = 'xx.zba.notice_lead'
const VARIANCE_KEY = 'xx.board_variance'

function lead(longerWhen: boolean): ClockRule {
  const rule = XX_PACK.manifest.rules.find((r) => r.key === LEAD_KEY)
  if (rule?.kind !== 'clock')
    throw new AppError(ErrorIds.DB_INVARIANT, 'the lead clock is missing', { key: LEAD_KEY })
  return {
    ...rule,
    length: {
      unit: 'days',
      cases: [{ when: { fact: 'determination', key: WETLAND_KEY, is: longerWhen }, value: 23 }],
      otherwise: 7,
    },
    overridePolicy: { policy: 'fixed' },
  }
}

export function xxWetlandLeadPack(longerWhen = true): StatePack {
  const rules: PackRule[] = XX_PACK.manifest.rules.map((r) =>
    r.key === LEAD_KEY ? lead(longerWhen) : r,
  )
  return xxPackWith({
    manifest: {
      rules,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === VARIANCE_KEY && c.abutters !== null
          ? {
              ...c,
              abutters: {
                ...c.abutters,
                conditionalRoles: [{ role: 'abutter_owner', when: WETLAND_KEY }],
              },
            }
          : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}

const HEARING_KEY = 'xx.zba.hearing'

function variancePack(
  rules: PackRule[],
  change: (c: ProceedingClassification) => ProceedingClassification,
): StatePack {
  return xxPackWith({
    manifest: {
      rules,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === VARIANCE_KEY ? change(c) : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}

function withWetlandRole(c: ProceedingClassification): ProceedingClassification {
  return c.abutters === null
    ? c
    : {
        ...c,
        abutters: {
          ...c.abutters,
          conditionalRoles: [{ role: 'abutter_owner', when: WETLAND_KEY }],
        },
      }
}

export function xxWetlandRoleOnlyPack(): StatePack {
  return variancePack(XX_PACK.manifest.rules, withWetlandRole)
}

export function xxWetlandStandaloneClockPack(): StatePack {
  const rules: PackRule[] = XX_PACK.manifest.rules.map((r) =>
    r.key === HEARING_KEY && r.kind === 'clock'
      ? { ...r, onlyWhen: { fact: 'determination', key: WETLAND_KEY, is: true } }
      : r,
  )
  return variancePack(rules, (c) => c)
}

const RECEIPT_LEAD_KEY = 'xx.zba.receipt_lead'
const RECEIPT_NOTICE_KEY = 'xx.zba.notice.wetland_receipt'

export function xxWetlandRoleAndReceiptNoticePack(): StatePack {
  const mail = XX_PACK.manifest.rules.find((r) => r.key === 'xx.zba.notice.mail')
  if (mail?.kind !== 'notice_requirement') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the mail notice is missing')
  }
  const baseLead = XX_PACK.manifest.rules.find((r) => r.key === LEAD_KEY)
  if (baseLead?.kind !== 'clock') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the lead clock is missing', { key: LEAD_KEY })
  }
  const receiptLead: PackRule = {
    ...baseLead,
    key: RECEIPT_LEAD_KEY,
    startEvent: 'application_received',
    direction: 'after',
    length: { unit: 'days', value: 5 },
    overridePolicy: { policy: 'fixed' },
  }
  const receipt: PackRule = {
    ...mail,
    key: RECEIPT_NOTICE_KEY,
    stage: 'on_receipt',
    leadRuleKey: RECEIPT_LEAD_KEY,
    onlyWhen: WETLAND_KEY,
  }
  return variancePack([...XX_PACK.manifest.rules, receiptLead, receipt], (c) => ({
    ...withWetlandRole(c),
    noticeRequirementKeys: [...c.noticeRequirementKeys, RECEIPT_NOTICE_KEY],
  }))
}

export const WETLAND_REVIEW_KEY = 'xx.zba.wetland_review'

export function xxWetlandBoundClockPack(): StatePack {
  const hearing = XX_PACK.manifest.rules.find((r) => r.key === HEARING_KEY)
  if (hearing?.kind !== 'clock') {
    throw new AppError(ErrorIds.DB_INVARIANT, 'the hearing clock is missing', { key: HEARING_KEY })
  }
  const review: PackRule = {
    ...hearing,
    key: WETLAND_REVIEW_KEY,
    label: 'Wetland review deadline',
    onlyWhen: { fact: 'determination', key: WETLAND_KEY, is: true },
  }
  return variancePack([...XX_PACK.manifest.rules, review], (c) => c)
}
