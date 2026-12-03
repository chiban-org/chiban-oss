import { describe, expect, it } from 'vitest'
import { proofLabelOf, proofLabelOverrides } from '@/features/notices/proofLabels'
import { XX_MA_NOTICES } from '@/test/packs/xx/mapAmendmentNotices'

function xxNotice(key: string) {
  const found = XX_MA_NOTICES.find((n) => n.key === key)
  if (found === undefined) throw new Error(`no notice ${key}`)
  return found
}

const SIGNED = 'Certificate of mailing signed by the commission secretary'

describe('proof method labels a notice rule gives', () => {
  it('labels a certificate of mailing on the mailed notice with the rule wording', () =>
    expect(proofLabelOf(xxNotice('xx.ma.notice.mail'), 'certificate_of_mailing')).toBe(SIGNED))

  it('keeps the plain label for a method the rule does not rename', () =>
    expect(proofLabelOf(xxNotice('xx.ma.notice.mail'), 'certified_mail')).toBe(
      'Certified mail receipt',
    ))

  it('keeps the plain label when no rule is known', () =>
    expect(proofLabelOf(undefined, 'certificate_of_mailing')).toBe('Certificate of mailing'))

  it('gathers the renamed methods of a set of rules', () =>
    expect(
      proofLabelOverrides([
        xxNotice('xx.ma.notice.posting'),
        xxNotice('xx.ma.notice.council_mail'),
      ]),
    ).toEqual({ certificate_of_mailing: SIGNED }))
})
