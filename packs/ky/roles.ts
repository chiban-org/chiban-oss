import type { PackRoles } from '@/features/packs/schema'
import { KY_PENALTY_KEY } from './rules/enforcement'
import { KY_CERTIFICATE_KEY, KY_MAP_UPDATE_KEY } from './rules/followUps'

export const KY_ROLES: PackRoles = {
  classifications: {
    buildingPermit: ['ky.bp_commercial', 'ky.bp_single_family'],
    tradePermit: 'ky.electrical',
    enforcement: ['ky.enforcement_zoning'],
    plumbingInspectorOwns: [],
  },
  rules: {
    buildingPermitDecision: null,
    zoningOrder: null,
    buildingCodeOrder: null,
    enforcementPenalty: KY_PENALTY_KEY,
    planningDecision: null,
    appealsDecision: null,
    planningCompleteness: null,
    appealsHearing: null,
    writtenDecision: null,
    decisionFiling: null,
    appealSuspension: null,
    adminAppealToBoard: 'ky.appeal.admin_to_boa',
    codeEditionRecord: null,
    codeEditionGate: null,
    regionalImpactGate: null,
    regionalImpactComment: null,
    regionalImpactDetermination: null,
    regionalImpactTransmittal: null,
    abutterListAge: null,
    filingLead: null,
    proximityNotice: null,
    appealsExercise: null,
    restrictionCertificate: KY_CERTIFICATE_KEY,
    officialMapUpdate: KY_MAP_UPDATE_KEY,
  },
  recordSeries: {
    rtkCorrespondence: 'ky.rs.open_records',
    complaintLog: 'ky.rs.complaints',
    codeEnforcementFiles: 'ky.rs.violation_files',
    publicParcelFiles: [
      'ky.rs.building_permits',
      'ky.rs.residential_building',
      'ky.rs.commercial_building',
      'ky.rs.certificates_of_occupancy',
    ],
  },
  ruleGroups: {
    building: [],
    board: ['ky.ma.', 'ky.boa.', 'ky.cu.', 'ky.aa.', 'ky.plat.'],
    portalBoardDeadlines: ['ky.appeal.'],
  },
  gates: { abutterListFresh: null, varianceRecorded: null },
  determinations: { regionalImpact: null },
  holds: { appealSuspension: null, enforcementSuspension: null },
  links: { reliance: null },
}
