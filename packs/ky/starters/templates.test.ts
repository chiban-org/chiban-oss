import { describe, expect, it } from 'vitest'
import { unknownMergeFields } from '@/features/templates/mergeFields'
import { checkTemplate } from '@/features/templates/templateChecks'
import { isDocTemplate, type TextTemplateBody } from '@/features/templates/templateSchema'
import { KY_PACK } from '../index'

function template(key: string): TextTemplateBody {
  for (const s of KY_PACK.starters) {
    for (const t of s.templates) {
      if (t.key === key && !isDocTemplate(t)) return t
    }
  }
  throw new Error(`no template ${key}`)
}

const MEETING_TOKEN = /\{\{(meeting|board|hearing|notice\.recipient|notice\.issuedOn)/

describe('Kentucky starter templates', () => {
  it('every template uses only the merge fields its kind allows', () => {
    for (const s of KY_PACK.starters) {
      for (const t of s.templates) {
        if (isDocTemplate(t)) continue
        expect(unknownMergeFields(t.body), t.key).toEqual([])
        expect(checkTemplate(t), t.key).toBeNull()
      }
    }
  })

  it('no letter template uses a meeting merge field', () => {
    for (const s of KY_PACK.starters) {
      for (const t of s.templates) {
        if (t.kind === 'letter' && !isDocTemplate(t))
          expect(t.body, t.key).not.toMatch(MEETING_TOKEN)
      }
    }
  })

  it('the sign template says ZONING CHANGE first and carries the town phone', () => {
    const sign = template('ma-sign')
    expect(sign.kind).toBe('letter')
    expect(sign.body.startsWith('ZONING CHANGE\n')).toBe(true)
    expect(sign.body).toContain('{{application.description}}')
    expect(sign.body).toContain('Current zone: {{application.currentZone}}')
    expect(sign.body).toContain('Proposed zone: {{application.proposedZone}}')
    expect(sign.body).toContain('Planning Commission telephone: {{town.phone}}')
    expect(sign.body).toMatch(/Date: _+/)
    expect(sign.body).toMatch(/Time: _+/)
    expect(sign.body).toMatch(/Place: _+/)
    expect(sign.body).toContain(
      'Print with ZONING CHANGE and the proposed change in letters 3 inches high and the date, time and place in letters at least 1 inch high, on durable material (KRS 100.212(1)).',
    )
  })

  it('every starter has at most one hearing_notice template', () => {
    for (const s of KY_PACK.starters) {
      expect(
        s.templates.filter((t) => t.kind === 'hearing_notice').length,
        s.id,
      ).toBeLessThanOrEqual(1)
    }
  })

  it('the map amendment hearing notice names the location, the cross streets and the mailing', () => {
    const body = template('ma-hearing-notice').body
    expect(body).toContain('{{notice.propertyLocation}}')
    expect(body).toContain('{{parcel.displayId}}')
    expect(body).toContain('{{party.applicant.name}}')
    expect(body).toMatch(/intersecting streets: _+ and _+/)
    expect(body).toContain(
      'This notice is published in the newspaper and mailed by first-class mail to the owner of every parcel adjoining the property (KRS 100.211(4), 100.212(2)).',
    )
  })

  it('each board hearing notice cites the statute that requires its notice', () => {
    expect(template('cu-hearing-notice').body).toContain('KRS 424.130(1)(d)')
    expect(template('cu-hearing-notice').body).toContain('KRS 100.237(6)')
    expect(template('aa-hearing-notice').body).toContain('KRS 100.263')
    expect(template('aa-hearing-notice').body).toContain(
      'appellant and the administrative official',
    )
    expect(template('var-hearing-notice').body).toContain('KRS 424.130(1)(d)')
    for (const key of ['cu', 'aa', 'var']) {
      expect(template(`${key}-hearing-notice`).kind).toBe('hearing_notice')
    }
  })

  it('the recommendation template asks for the summary of evidence and the KRS 100.213(1) finding', () => {
    const t = template('ma-recommendation')
    expect(t.kind).toBe('letter')
    expect(t.body.split('\n')).toContain('Recommendation')
    for (const heading of [
      'Findings of fact',
      'Summary of the evidence and testimony of proponents and opponents (KRS 100.211(2)(f))',
      'Finding under KRS 100.213(1)',
      'Recommended conditions',
      'Vote',
    ]) {
      expect(t.body).toContain(heading)
    }
    expect(t.body.match(/^\[ \] /gm)).toHaveLength(3)
  })

  it('the transmittal takes its wording from the regime and the recommendation', () => {
    const t = template('ma-transmittal')
    expect(t.kind).toBe('letter')
    expect(t.body).toContain('{{transmittal.recommendationLine}}')
    expect(t.body).toContain('{{transmittal.legislativeLine}}')
    expect(t.body).not.toContain('KRS 100.211(8)')
    expect(t.body).not.toContain('90 days')
  })

  it('ships no citation, final order or restriction certificate template', () => {
    const keys = KY_PACK.starters.flatMap((s) => s.templates.map((t) => t.key))
    expect(keys).not.toContain('ky-citation')
    expect(keys).not.toContain('ky-final-order')
    expect(keys).not.toContain('ky-restriction-certificate')
    expect(KY_PACK.starters.flatMap((s) => s.templates).some((t) => t.kind === 'certificate')).toBe(
      false,
    )
  })
})
