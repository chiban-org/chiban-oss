import { z } from 'zod'

const key = z.string().min(1)
const absentOr = key.nullable()

export const ClassificationRolesSchema = z.object({
  buildingPermit: z.array(key),
  tradePermit: absentOr,
  enforcement: z.array(key),
  plumbingInspectorOwns: z.array(key),
})

export const RuleRolesSchema = z.object({
  buildingPermitDecision: absentOr,
  zoningOrder: absentOr,
  buildingCodeOrder: absentOr,
  enforcementPenalty: absentOr,
  rtkResponse: key,
  rtkStatedTime: key,
  planningDecision: absentOr,
  appealsDecision: absentOr,
  planningCompleteness: absentOr,
  appealsHearing: absentOr,
  writtenDecision: absentOr,
  decisionFiling: absentOr,
  appealSuspension: absentOr,
  adminAppealToBoard: absentOr,
  codeEditionRecord: absentOr,
  codeEditionGate: absentOr,
  regionalImpactGate: absentOr,
  regionalImpactComment: absentOr,
  regionalImpactDetermination: absentOr,
  regionalImpactTransmittal: absentOr,
  abutterListAge: absentOr,
  filingLead: absentOr,
  proximityNotice: absentOr,
  appealsExercise: absentOr,
  restrictionCertificate: absentOr,
  officialMapUpdate: absentOr,
})

export const RecordSeriesRolesSchema = z.object({
  rtkCorrespondence: key,
  complaintLog: key,
  codeEnforcementFiles: key,
  publicParcelFiles: z.array(key),
})

export const RuleGroupRolesSchema = z.object({
  building: z.array(key),
  board: z.array(key),
  portalBoardDeadlines: z.array(key),
})

export const GateRolesSchema = z.object({
  abutterListFresh: absentOr,
  varianceRecorded: absentOr,
})

export const DeterminationRolesSchema = z.object({
  regionalImpact: absentOr,
})

export const HoldRolesSchema = z.object({
  appealSuspension: absentOr,
  enforcementSuspension: absentOr,
})

export const LinkRolesSchema = z.object({
  reliance: absentOr,
})

export const PackRolesSchema = z.object({
  classifications: ClassificationRolesSchema,
  rules: RuleRolesSchema,
  recordSeries: RecordSeriesRolesSchema,
  ruleGroups: RuleGroupRolesSchema,
  gates: GateRolesSchema,
  determinations: DeterminationRolesSchema,
  holds: HoldRolesSchema,
  links: LinkRolesSchema,
})
export type PackRoles = z.infer<typeof PackRolesSchema>
export type RuleRole = keyof PackRoles['rules']
