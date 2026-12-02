import type { NoticeRequirementRule, PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { XX_RESOLVER_KEY } from './resolver'
import { xxPackWith } from './variants'

const WETLAND_DETERMINATION_KEY = 'xx.wetland_buffer'
const WETLAND_NOTICE_KEY = 'xx.zba.notice.wetland'
const VARIANCE_KEY = 'xx.board_variance'

const WETLAND_NOTICE: NoticeRequirementRule = {
  kind: 'notice_requirement',
  key: WETLAND_NOTICE_KEY,
  version: 1,
  label: 'Variance mailed notice to wetland buffer neighbours',
  citation: { label: 'Vellmora Land Act 14', url: 'https://laws.example/vellmora/land-act' },
  channel: 'verified_mail',
  recipients: { roles: ['water_office'] },
  leadRuleKey: 'xx.zba.notice_lead',
  onlyWhen: WETLAND_DETERMINATION_KEY,
  stage: 'before_hearing',
  overridePolicy: { policy: 'fixed' },
}

export function xxWetlandPack(): StatePack {
  const rules: PackRule[] = [...XX_PACK.manifest.rules, WETLAND_NOTICE]
  return xxPackWith({
    manifest: {
      rules,
      classifications: XX_PACK.manifest.classifications.map((c) =>
        c.key === VARIANCE_KEY && c.abutters !== null
          ? {
              ...c,
              abutters: {
                ...c.abutters,
                resolverKey: XX_RESOLVER_KEY,
                roles: ['applicant'],
                conditionalRoles: [
                  { role: 'abutter_owner', when: WETLAND_DETERMINATION_KEY },
                  { role: 'water_office', when: WETLAND_DETERMINATION_KEY },
                ],
              },
              noticeRequirementKeys: [...c.noticeRequirementKeys, WETLAND_NOTICE_KEY],
            }
          : c,
      ),
    },
    pack: { ruleAreas: [{ title: 'All rules', rules }] },
  })
}
