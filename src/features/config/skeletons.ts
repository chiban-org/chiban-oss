import type { DbOrTx } from '@/db/client'
import { isApplicationClassification } from '@/features/applications/applicationTypeSchema'
import { BOARD_SETTINGS_DEFAULT, boardSettingsDefault } from '@/features/boards/boardSettings'
import { EMPTY_REGIONAL_CONTACTS } from '@/features/boards/regionalContacts'
import { activeBoards } from '@/features/boards/townBoards'
import { settingDefault } from '@/features/clocks/ruleEngine'
import type { ConfigKind } from '@/features/config/kinds'
import { prefixFromLabel } from '@/features/config/newItemKey'
import {
  PLACEHOLDER_ADOPTED_ON,
  PLACEHOLDER_AUTHORITY,
  PLACEHOLDER_CODE_SECTION,
} from '@/features/config/placeholderChecks'
import { slugKey } from '@/features/forms/fieldKeys'
import { defaultLocalOptionsBody } from '@/features/localOptions/evaluate'
import { EMPTY_NOTIFICATION_WORDING } from '@/features/notifications/wording/wordingSchema'
import { loadPack } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { packRoles } from '@/features/packs/roles'
import type { PackRule } from '@/features/packs/schema'
import { EMPTY_REVIEW_ROUTES } from '@/features/reviews/routesSchema'
import { EMPTY_AUTHORITY_SLOTS, EMPTY_ORDERING_SLOTS } from '@/features/slots/slotSettings'
import { defaultDoc } from '@/features/templates/kinds/documentKinds'
import { TOWN_PROFILE_SKELETON } from '@/features/town/profileSchema'

export async function skeletonBodyFor(
  db: DbOrTx,
  kind: ConfigKind,
  key: string,
  label: string = key,
): Promise<unknown> {
  if (kind === 'board_settings') return boardSettingsDefault(await activeBoards(db))
  return skeletonBody(kind, key, label)
}

function townRuleStartValue(rule: PackRule | null): number {
  if (rule?.kind === 'clock' && 'value' in rule.length) return rule.length.value
  return settingDefault(rule)
}

function inspectionTypeFor(label: string): string {
  return slugKey(label.replace(/\s*inspection\s*$/i, ''))
}

function starterClassification(): string | undefined {
  return (
    packRoles().classifications.buildingPermit[0] ??
    activePack().classificationKeys.find(isApplicationClassification)
  )
}

function mandatoryRuleKeysOf(classification: string | undefined): string[] {
  return loadPack().classifications.find((c) => c.key === classification)?.mandatoryRuleKeys ?? []
}

export function skeletonBody(kind: ConfigKind, key: string, label: string = key): unknown {
  switch (kind) {
    case 'form':
      return {
        key,
        label,
        fields: [
          { key: 'description', label: 'Description of work', type: 'textarea', required: true },
        ],
      }
    case 'fee_schedule':
      return {
        key,
        label,
        lines: [{ code: 'fee', label: 'Fee', due: 'at_approval', expr: { op: 'flat', cents: 0 } }],
      }
    case 'template':
      return { key, label, kind: 'letter', format: 'doc', doc: defaultDoc('letter') }
    case 'condition_library':
      return {
        key,
        label,
        conditions: [{ code: 'C1', text: 'Describe the condition', blocksIssuance: false }],
      }
    case 'inspection_checklist':
      return {
        key,
        inspectionType: inspectionTypeFor(label),
        label,
        final: false,
        items: [{ key: 'item-1', label: 'Describe the check', required: true }],
      }
    case 'town_rule_setting':
      return {
        ruleKey: key,
        value: townRuleStartValue(loadPack().rules.find((r) => r.key === key) ?? null),
      }
    case 'local_code_amendment':
      return {
        title: label,
        codeSection: PLACEHOLDER_CODE_SECTION,
        adoptingAuthority: PLACEHOLDER_AUTHORITY,
        adoptedOn: PLACEHOLDER_ADOPTED_ON,
        reviewBoardConfirmedOn: null,
      }
    case 'payment_settings':
      return {
        key: 'default',
        convenienceFee: { basisPoints: 0, fixedCents: 0, appliesTo: [] },
        receiptFooter: '',
        checksPayableTo: 'the Town',
      }
    case 'inspection_settings':
      return activePack().inspectionSettingsDefault
    case 'local_options':
      return defaultLocalOptionsBody(activePack().manifest.localOptions)
    case 'board_settings':
      return BOARD_SETTINGS_DEFAULT
    case 'regional_contacts':
      return EMPTY_REGIONAL_CONTACTS
    case 'review_routes':
      return EMPTY_REVIEW_ROUTES
    case 'town_profile':
      return TOWN_PROFILE_SKELETON
    case 'notification_wording':
      return EMPTY_NOTIFICATION_WORDING
    case 'authority_slots':
      return EMPTY_AUTHORITY_SLOTS
    case 'ordering_slots':
      return EMPTY_ORDERING_SLOTS
    case 'application_type': {
      const classification = starterClassification()
      return {
        key,
        label,
        prefix: prefixFromLabel(label),
        classification,
        formKey: 'form-key',
        feeScheduleKey: 'fee-key',
        conditionLibraryKey: 'conditions-key',
        checklistKeys: [],
        templateKeys: [],
        payTiming: 'at_approval',
        attestationText: 'I attest that the information in this application is true and complete.',
        bindings: mandatoryRuleKeysOf(classification),
        workflow: { substeps: [], closesOn: 'final_inspection_passed' },
      }
    }
  }
}
