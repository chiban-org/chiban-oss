import { z } from 'zod'
import { localOptionManifestIssues } from '../localOptionChecks'
import {
  type AbutterParams,
  AbutterParamsSchema,
  type ProceedingClassification,
  ProceedingClassificationSchema,
} from './boards'
import { type BoardType, BoardTypeSchema } from './boardTypes'
import { caseKindRequirementIssues } from './caseKindRequirements'
import { citationIssues } from './citationIssues'
import { clockShapeIssues } from './clockShapeIssues'
import {
  type AgencyRecipient,
  AgencyRecipientSchema,
  type Determination,
  DeterminationSchema,
} from './determinations'
import {
  type DisclosureManifest,
  DisclosureManifestFields,
  disclosureIssues,
} from './disclosureRules'
import {
  CeaseAndDesistRuleSchema,
  CitationRuleSchema,
  CivilPenaltyRuleSchema,
  CureNoticeRuleSchema,
} from './enforcement'
import { followUpIssues } from './followUpIssues'
import {
  type HoldKind,
  HoldKindSchema,
  type Lifecycle,
  type LifecycleRole,
  LifecycleRoleSchema,
  LifecycleSchema,
  type LinkKind,
  LinkKindSchema,
  type PackEvent,
  PackEventSchema,
  type PackSwitch,
  PackSwitchSchema,
} from './lifecycle'
import { lifecycleIssues } from './lifecycleIssues'
import { type LocalOptionsDeclaration, LocalOptionsDeclarationSchema } from './localOptions'
import { contractReferenceIssues } from './manifestReferences'
import { mapAmendmentIssues } from './mapAmendmentIssues'
import { orderLifecycleIssues } from './orderLifecycleIssues'
import { phaseFourIssues } from './phaseFourChecks'
import { type PhaseFourManifest, PhaseFourManifestFields } from './phaseFourManifest'
import {
  type CodeEditionEntry,
  CodeEditionEntrySchema,
  type RecordSeries,
  RecordSeriesSchema,
} from './records'
import { roleIssues } from './roleChecks'
import { type PackRoles, PackRolesSchema } from './roles'
import {
  cureIssues,
  deliveryIssues,
  penaltyRoleIssues,
  receiptStageIssues,
  settingClockIssues,
} from './ruleShapeIssues'
import {
  ClockRuleSchema,
  DecisionDeliveryRuleSchema,
  EffectRuleSchema,
  GateRuleSchema,
  ListAgeRuleSchema,
  NoticeRequirementRuleSchema,
  ProximityRuleSchema,
  RecordRuleSchema,
  TownSettingRuleSchema,
} from './rules'
import { townTargetIssues } from './townTargetIssues'
import { triggeredClockIssues } from './triggeredClockIssues'
import { VOCABULARY_MANIFEST_FIELDS, type VocabularyManifest, vocabularyIssues } from './vocabulary'

export const PackRuleSchema = z
  .union([
    ClockRuleSchema,
    GateRuleSchema,
    ListAgeRuleSchema,
    ProximityRuleSchema,
    RecordRuleSchema,
    EffectRuleSchema,
    TownSettingRuleSchema,
    NoticeRequirementRuleSchema,
    DecisionDeliveryRuleSchema,
    CeaseAndDesistRuleSchema,
    CivilPenaltyRuleSchema,
    CureNoticeRuleSchema,
    CitationRuleSchema,
  ])
  .refine(
    (r) =>
      r.key.startsWith('town.')
        ? r.citation.label === 'Town rule' && r.citation.url === null
        : r.citation.url !== null,
    {
      message: 'town rules cite "Town rule" with no url; all others need a url',
      path: ['citation'],
    },
  )
export type PackRule = z.infer<typeof PackRuleSchema>

export const PackManifestSchema = z
  .object({
    id: z.string().min(1),
    version: z.string().min(1),
    rules: z.array(PackRuleSchema).min(1),
    classifications: z.array(ProceedingClassificationSchema).min(1),
    codeEditions: z.array(CodeEditionEntrySchema).min(1),
    recordSeries: z.array(RecordSeriesSchema).min(1),
    recordSeriesDefaults: z.object({
      byClassification: z.record(z.string(), z.string()),
      byApplicationType: z.record(z.string(), z.string()),
    }),
    abutterParams: z.array(AbutterParamsSchema).min(1),
    roles: PackRolesSchema,
    localOptions: LocalOptionsDeclarationSchema,
    determinations: z.array(DeterminationSchema),
    agencyRecipients: z.array(AgencyRecipientSchema),
    boardTypes: z.array(BoardTypeSchema),
    lifecycles: z.array(LifecycleSchema).optional(),
    lifecycleRoles: z.array(LifecycleRoleSchema).optional(),
    events: z.array(PackEventSchema).optional(),
    switches: z.array(PackSwitchSchema).optional(),
    holdKinds: z.array(HoldKindSchema).optional(),
    linkKinds: z.array(LinkKindSchema).optional(),
    ...PhaseFourManifestFields,
    ...DisclosureManifestFields,
    ...VOCABULARY_MANIFEST_FIELDS,
  })
  .superRefine((m, ctx) => {
    const keys = new Set(m.rules.map((r) => r.key))
    const seen = new Set<string>()
    for (const r of m.rules) {
      const id = `${r.key}@${r.version}`
      if (seen.has(id)) ctx.addIssue({ code: 'custom', message: `duplicate rule ${id}` })
      seen.add(id)
    }
    for (const c of m.classifications) {
      for (const k of c.mandatoryRuleKeys) {
        if (!keys.has(k)) ctx.addIssue({ code: 'custom', message: `unknown mandatory rule ${k}` })
      }
      for (const k of c.noticeRequirementKeys) {
        if (!keys.has(k)) ctx.addIssue({ code: 'custom', message: `unknown notice rule ${k}` })
      }
    }
    const targets = {
      ruleKeys: keys,
      classificationKeys: new Set(m.classifications.map((c) => c.key)),
      seriesKeys: new Set(m.recordSeries.map((r) => r.key)),
      holdKindKeys: new Set((m.holdKinds ?? []).map((k) => k.key)),
      linkKinds: m.linkKinds ?? [],
    }
    const issues = [
      ...roleIssues(m.roles, targets),
      ...settingClockIssues(m.rules),
      ...townTargetIssues(m.rules),
      ...clockShapeIssues(m.rules),
      ...followUpIssues(m),
      ...triggeredClockIssues(m.rules),
      ...deliveryIssues(m.rules),
      ...receiptStageIssues(m.rules),
      ...cureIssues(m.rules),
      ...citationIssues(m.rules, m.boardTypes, m.localOptions),
      ...penaltyRoleIssues(m.roles, m.rules),
      ...localOptionManifestIssues(m),
      ...mapAmendmentIssues(m.rules),
      ...contractReferenceIssues(m),
      ...lifecycleIssues(m),
      ...phaseFourIssues(m),
      ...disclosureIssues(m),
      ...orderLifecycleIssues(m),
      ...caseKindRequirementIssues(m),
      ...vocabularyIssues(m),
    ]
    for (const message of issues) ctx.addIssue({ code: 'custom', message })
  })
export type PackManifestData = z.infer<typeof PackManifestSchema>

export interface PackManifest extends PhaseFourManifest, DisclosureManifest, VocabularyManifest {
  id: string
  version: string
  rules: PackRule[]
  classifications: ProceedingClassification[]
  codeEditions: CodeEditionEntry[]
  recordSeries: RecordSeries[]
  recordSeriesDefaults: {
    byClassification: Record<string, string>
    byApplicationType: Record<string, string>
  }
  abutterParams: AbutterParams[]
  roles: PackRoles
  localOptions: LocalOptionsDeclaration
  determinations: Determination[]
  agencyRecipients: AgencyRecipient[]
  boardTypes: BoardType[]
  lifecycles?: Lifecycle[]
  lifecycleRoles?: LifecycleRole[]
  events?: PackEvent[]
  switches?: PackSwitch[]
  holdKinds?: HoldKind[]
  linkKinds?: LinkKind[]
}
