import type {
  Lifecycle,
  LinkKind,
  OnlyWhen,
  ProceedingClassification,
  StatePack,
} from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_SR_CITATION } from './lifecycleRules'
import { withPhaseFiveLinks } from './phaseFive'

export const XX_REVOCATION_LINK = 'xx.revocation_of'
export const XX_REVOKING_TYPE_KEY = 'RC'
const LIFECYCLE_KEY = 'xx.revoking_challenge'
const CLASSIFICATION_KEY = 'xx.revoking_challenge'

function challenge(kindInput: Record<string, string> | null, parentWhen?: OnlyWhen): Lifecycle {
  return {
    key: LIFECYCLE_KEY,
    version: 1,
    caseKind: 'application',
    initial: 'submitted',
    states: [
      { key: 'submitted', label: 'Filed', category: 'intake' },
      {
        key: 'sustained',
        label: 'Challenge sustained',
        category: 'closed_approved',
        terminal: true,
      },
    ],
    transitions: [
      {
        key: 'overturn',
        label: 'Overturn the permit',
        from: 'submitted',
        to: 'sustained',
        action: { type: 'staff_action' },
        actors: ['court'],
        citation: XX_SR_CITATION,
        effects: [
          {
            type: 'reverse_parent',
            link: XX_REVOCATION_LINK,
            transitions: ['issue'],
            transition: 'revoke',
            ...(kindInput === null ? {} : { kindInput }),
            ...(parentWhen === undefined ? {} : { parentWhen }),
          },
        ],
      },
    ],
  }
}

const CLASSIFICATION: ProceedingClassification = {
  key: CLASSIFICATION_KEY,
  label: 'Revoking challenge',
  mandatoryRuleKeys: [],
  boardKind: null,
  abutters: null,
  noticeRequirementKeys: [],
  requiredSubsteps: [],
  directIssueAllowed: false,
  hearing: 'optional',
  recordingRequired: false,
  appealRights: 'A ruling may be appealed in the Vellmora court within 30 days.',
  lifecycleKey: LIFECYCLE_KEY,
}

const LINK: LinkKind = {
  key: XX_REVOCATION_LINK,
  label: 'Challenge of the permit',
  from: 'application',
  to: 'application',
  targetsMove: true,
}

function packWith(kindInput: Record<string, string> | null, parentWhen?: OnlyWhen): StatePack {
  const m = XX_PACK.manifest
  return {
    ...XX_PACK,
    manifest: {
      ...m,
      classifications: [...m.classifications, CLASSIFICATION],
      lifecycles: [...(m.lifecycles ?? []), challenge(kindInput, parentWhen)],
      linkKinds: withPhaseFiveLinks([LINK]),
    },
    classificationKeys: [...XX_PACK.classificationKeys, CLASSIFICATION_KEY],
  }
}

export const XX_CHILD_REVOKE = packWith({ closureReason: 'revoked_on_appeal' })
export const XX_CHILD_REVOKE_WITHOUT_REASON = packWith(null)
export const XX_CHILD_REVOKE_WHILE_ACTIVE = packWith(
  { closureReason: 'revoked_on_appeal' },
  { fact: 'category', in: ['active'] },
)
export const XX_REVOKING_CLASSIFICATION_KEY = CLASSIFICATION_KEY
