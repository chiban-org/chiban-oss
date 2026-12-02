import type { PackText } from '@/features/packs/packText'
import { SIGNER_ROLES } from '@/features/town/profileSchema'

export const NEUTRAL_AGENCY_LABEL = 'State environmental agency'

export const NEUTRAL_PACK_TEXT: PackText = {
  signerRoleLabels: {},
  signerRoles: SIGNER_ROLES,
  lockedTexts: {},
  agencyLabel: NEUTRAL_AGENCY_LABEL,
  receiptNotices: false,
  significanceQuestion: false,
  recordsAcknowledgement: false,
  vocabulary: {
    recordsLaw: 'Public Records',
    recordsRequest: 'Public Records request',
    governingBody: 'governing body',
    appealsBoardLabel: 'Appeals board',
    boardLabel: {},
    boardShort: {},
    boardAbbrev: {},
  },
}
