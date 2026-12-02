import { AppError, ErrorIds } from '@/constants/errorIds'
import type { PackRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from './index'
import { xxPackWith } from './variants'

export const XX_NOTICE_WINDOW_KEY = 'xx.zba.notice.mail'

export function xxNoticeWindowPack(): StatePack {
  const rules: PackRule[] = XX_PACK.manifest.rules.map((r) => {
    if (r.key !== XX_NOTICE_WINDOW_KEY) return r
    if (r.kind !== 'notice_requirement') {
      throw new AppError(ErrorIds.DB_INVARIANT, 'the mail notice is missing')
    }
    return { ...r, earliestBefore: { unit: 'days', value: 21 } }
  })
  return xxPackWith({ manifest: { rules }, pack: { ruleAreas: [{ title: 'All rules', rules }] } })
}
