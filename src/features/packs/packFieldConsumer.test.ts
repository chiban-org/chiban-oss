import { describe, expect, it } from 'vitest'
import { FIELD_PROBES } from '@/features/packs/fieldProbes'
import {
  FIELDS_WITHOUT_A_SYNCHRONOUS_READER,
  FIELDS_WITHOUT_CONSUMER,
} from '@/features/packs/probes/unprobedFields'
import { VOCABULARY_KIND_SCHEMAS } from '@/features/packs/probes/vocabulary'
import {
  AbutterParamsSchema,
  AgencyRecipientSchema,
  AreaKindSchema,
  AuthoritySlotSchema,
  BoardTypeSchema,
  CeaseAndDesistRuleSchema,
  CitationRuleSchema,
  CivilPenaltyRuleSchema,
  ClockRuleSchema,
  CodeEditionEntrySchema,
  CureNoticeRuleSchema,
  DecisionDeliveryRuleSchema,
  DeterminationSchema,
  EffectRuleSchema,
  GateRuleSchema,
  HoldKindSchema,
  LinkKindSchema,
  ListAgeRuleSchema,
  LocalOptionConstraintSchema,
  LocalOptionSchema,
  NoticeRequirementRuleSchema,
  OrderingSlotSchema,
  ProceedingClassificationSchema,
  ProximityRuleSchema,
  RecordRuleSchema,
  RecordSeriesSchema,
  TownFactSchema,
  TownSettingRuleSchema,
  VestingKindSchema,
} from '@/features/packs/schema'
import { AppealRouteSchema } from '@/features/packs/schema/appealRoutes'
import { DisclosureRuleSchema } from '@/features/packs/schema/disclosureRules'
import { leafPaths } from '@/features/packs/schemaPaths'

const KIND_SCHEMAS = {
  clock: ClockRuleSchema,
  gate: GateRuleSchema,
  required_record: RecordRuleSchema,
  effect: EffectRuleSchema,
  town_setting: TownSettingRuleSchema,
  list_age: ListAgeRuleSchema,
  proximity: ProximityRuleSchema,
  notice_requirement: NoticeRequirementRuleSchema,
  decision_delivery: DecisionDeliveryRuleSchema,
  cease_and_desist: CeaseAndDesistRuleSchema,
  civil_penalty: CivilPenaltyRuleSchema,
  cure_notice: CureNoticeRuleSchema,
  citation: CitationRuleSchema,
  classification: ProceedingClassificationSchema,
  code_edition: CodeEditionEntrySchema,
  record_series: RecordSeriesSchema,
  abutter_params: AbutterParamsSchema,
  local_option: LocalOptionSchema,
  town_fact: TownFactSchema,
  local_option_constraint: LocalOptionConstraintSchema,
  determination: DeterminationSchema,
  agency_recipient: AgencyRecipientSchema,
  board_type: BoardTypeSchema,
  hold_kind: HoldKindSchema,
  link_kind: LinkKindSchema,
  authority_slot: AuthoritySlotSchema,
  ordering_slot: OrderingSlotSchema,
  vesting_kind: VestingKindSchema,
  area_kind: AreaKindSchema,
  appeal_route: AppealRouteSchema,
  disclosure: DisclosureRuleSchema,
  ...VOCABULARY_KIND_SCHEMAS,
} as const

const DISCRIMINATOR = 'kind'

const UNPROBED: ReadonlySet<string> = new Set([
  ...FIELDS_WITHOUT_CONSUMER,
  ...FIELDS_WITHOUT_A_SYNCHRONOUS_READER,
])

function declaredFields(): string[] {
  return Object.entries(KIND_SCHEMAS).flatMap(([kind, schema]) =>
    leafPaths(schema)
      .filter((p) => p !== DISCRIMINATOR || kind === 'classification')
      .map((p) => `${kind}.${p}`),
  )
}

describe('pack field consumers', () => {
  it('walks every declared field of every rule kind, classification, and code edition', () => {
    const fields = declaredFields()
    expect(fields).toEqual(
      expect.arrayContaining([
        'clock.length.value',
        'clock.consequence.text',
        'clock.extension.allowed',
        'gate.appliesTo',
        'gate.appliesWhen.option',
        'gate.appliesWhen.is',
        'gate.appliesWhen.in',
        'cease_and_desist.recipientRoles',
        'cease_and_desist.courtFilingLeadDays',
        'cease_and_desist.ownerNotFoundFallback.publicationWeeks',
        'civil_penalty.firstOffenseCentsPerDay',
        'civil_penalty.subsequentCentsPerDay',
        'town_setting.overridePolicy.default',
        'classification.mandatoryRuleKeys',
        'code_edition.electionWindow.until',
        'code_edition.components.code',
        'local_option.gates.classifications',
        'local_option_constraint.refusal',
        'citation.offers.provisionKinds',
        'citation.responseBusinessDaysWhen.option',
        'citation.texts.waiver',
      ]),
    )
  })

  it('every declared pack field has a probe or is named as unprobed', () => {
    const missing = declaredFields().filter(
      (f) => FIELD_PROBES[f] === undefined && !UNPROBED.has(f),
    )
    expect(missing, `fields with no probe: ${missing.join(', ')}`).toEqual([])
  })

  it('every field named as unprobed is declared and has no probe', () => {
    const declared = new Set(declaredFields())
    const stale = [...UNPROBED].filter((f) => !declared.has(f) || FIELD_PROBES[f] !== undefined)
    expect(
      stale,
      `named as unprobed but declared with a probe or not declared: ${stale.join(', ')}`,
    ).toEqual([])
  })

  it('every probe names a declared pack field', () => {
    const declared = new Set(declaredFields())
    const stale = Object.keys(FIELD_PROBES).filter((f) => !declared.has(f))
    expect(stale, `probes for fields that do not exist: ${stale.join(', ')}`).toEqual([])
  })

  it.each(
    Object.keys(FIELD_PROBES),
  )('every declared pack field changes an engine outcome: %s', (field) => {
    const probe = FIELD_PROBES[field]
    if (probe === undefined) throw new Error(`no probe for ${field}`)
    const { before, after } = probe.run()
    expect(after, `changing ${field} did not change any engine outcome`).not.toEqual(before)
  })
})
