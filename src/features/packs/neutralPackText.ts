import type { PackText } from '@/features/packs/packText'
import { SIGNER_ROLES } from '@/features/town/profileSchema'

export const NEUTRAL_AGENCY_LABEL = 'State environmental agency'

export const NEUTRAL_PACK_TEXT: PackText = {
  signerRoleLabels: {},
  signerRoles: SIGNER_ROLES,
  lockedTexts: {},
  receiptNotices: false,
  significanceQuestion: false,
  recordsAcknowledgement: false,
  vocabulary: {
    recordsLaw: 'Public Records',
    recordsRequest: 'Public Records request',
    governingBody: 'governing body',
    appealsBoardLabel: 'Appeals board',
    planningBoardLabel: 'Planning Board',
    boardLabel: {},
    boardShort: {},
    boardAbbrev: {},
  },
}
