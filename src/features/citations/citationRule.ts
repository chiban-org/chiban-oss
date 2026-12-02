import { AppError, ErrorIds } from '@/constants/errorIds'
import type { ProvisionKind } from '@/db/schema'
import { conditionHolds } from '@/features/localOptions/evaluate'
import { loadPack, type Pack, ruleByKey } from '@/features/packs/loadPack'
import type {
  CitationOffer,
  CitationRule,
  CitationServiceMethod,
  ClockRule,
  LocalOptionsDeclaration,
  LocalOptionValues,
} from '@/features/packs/schema'

export function packCitationRule(): CitationRule | null {
  return latest(loadPack().rules.filter((r): r is CitationRule => r.kind === 'citation'))
}

export function citationRuleAt(key: string, version: number): CitationRule {
  const rule = ruleByKey(loadPack(), key, version)
  if (rule.kind !== 'citation') {
    throw new AppError(ErrorIds.PACK_INVALID, 'Rule is not a citation rule', { key, version })
  }
  return rule
}

function latest<T extends { version: number }>(rules: readonly T[]): T | null {
  return rules.reduce<T | null>(
    (best, r) => (best === null || r.version > best.version ? r : best),
    null,
  )
}

function clockOf(pack: Pack, key: string): ClockRule {
  const clock = latest(
    pack.rules.filter((r): r is ClockRule => r.key === key && r.kind === 'clock'),
  )
  if (clock === null) {
    throw new AppError(ErrorIds.PACK_INVALID, 'A citation rule names a missing clock', { key })
  }
  return clock
}

export function citationClocks(
  pack: Pack,
  rule: CitationRule,
): { response: ClockRule; hearingNotice: ClockRule; appeal: ClockRule } {
  return {
    response: clockOf(pack, rule.responseRuleKey),
    hearingNotice: clockOf(pack, rule.hearingNoticeRuleKey),
    appeal: clockOf(pack, rule.appealRuleKey),
  }
}

export function offersOpenUnder(
  rule: CitationRule,
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): CitationOffer[] {
  return rule.offers.filter((offer) => offer.when.every((c) => conditionHolds(c, values, decl)))
}

export function offerCovers(offer: CitationOffer, kind: ProvisionKind): boolean {
  return (offer.provisionKinds as readonly string[]).includes(kind)
}

export function responseLength(
  rule: CitationRule,
  response: ClockRule,
  values: LocalOptionValues,
  decl: LocalOptionsDeclaration,
): { unit: 'days' | 'business_days'; value: number } {
  const length = response.length
  if (length.unit !== 'days' || !('value' in length)) {
    throw new AppError(ErrorIds.PACK_INVALID, 'A citation response clock counts in days', {
      key: response.key,
    })
  }
  const business =
    rule.responseBusinessDaysWhen !== null &&
    conditionHolds(rule.responseBusinessDaysWhen, values, decl)
  return { unit: business ? 'business_days' : 'days', value: length.value }
}

export function offeredServiceMethods(rule: CitationRule): readonly CitationServiceMethod[] {
  return rule.serviceMethods
}

export function citationTexts(rule: CitationRule): CitationRule['texts'] {
  return rule.texts
}

export function civilOffenseConfirmation(rule: CitationRule): string {
  return `The town has confirmed that this ordinance section says each violation is a civil offense (${rule.civilOffenseCitation.label}).`
}
