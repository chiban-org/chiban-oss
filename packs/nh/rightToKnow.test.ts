import { NH_RTK_EXEMPTIONS } from '@packs/nh/rtkExemptions'
import { describe, expect, it } from 'vitest'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { computeSubjectDue } from '@/features/clocks/subjectDue'
import { packHolidayCalendar } from '@/features/packs/holidays'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import { activePack } from '@/features/packs/registry'
import { OTHER_LAW_EXEMPTION_KEY } from '@/features/packs/schema'
import type { CivilDate } from '@/types/civilDate'

const d = (s: string) => s as CivilDate

describe('right-to-know rules', () => {
  it('response rule counts 5 business days', () => {
    const rule = ruleByKey(loadPack(), 'nh.rtk.response')
    if (rule.kind !== 'clock') throw new Error('not a clock')
    const due = computeSubjectDue(rule, d('2027-07-02'), {
      holidays: packHolidayCalendar(),
      packVersion: loadPack().version,
      policy: activePack().counting,
    })
    expect(due.due).toBe('2027-07-12')
    expect(due.countingMethod).toContain('5 business days after 2027-07-02')
    expect(rule.citation.label).toBe('RSA 91-A:4 IV(b)')
    expect(rule.extension.allowed).toBe(false)
  })

  it('denial statement requires an exemption and an explanation', () => {
    const rule = ruleByKey(loadPack(), 'nh.rtk.denial_statement')
    if (rule.kind !== 'required_record') throw new Error('not a record rule')
    expect(rule.fields).toEqual(['exemption', 'explanation'])
    expect(rule.citation.label).toBe('RSA 91-A:4 IV(c)')
  })

  it('exemption catalog has fourteen paragraphs from I to XIII including I-a', () => {
    expect(NH_RTK_EXEMPTIONS.map((e) => e.paragraph)).toEqual([
      'I',
      'I-a',
      'II',
      'III',
      'IV',
      'V',
      'VI',
      'VII',
      'VIII',
      'IX',
      'X',
      'XI',
      'XII',
      'XIII',
    ])
  })

  it('no exemption key repeats and every one cites RSA 91-A:5', () => {
    const keys = NH_RTK_EXEMPTIONS.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const e of NH_RTK_EXEMPTIONS) {
      expect(e.key).toBe(`nh.rtk.91a5.${e.paragraph.toLowerCase()}`)
      expect(e.citation.label).toBe(`RSA 91-A:5 ${e.paragraph}`)
      expect(e.citation.url).toBe('https://gc.nh.gov/rsa/html/VI/91-A/91-A-5.htm')
      expect(e.label.length).toBeGreaterThan(10)
    }
    expect(OTHER_LAW_EXEMPTION_KEY).toBe('other_law')
  })

  it('X(a) is not an exemption', () => {
    expect(NH_RTK_EXEMPTIONS.some((e) => /^X\([a-c]\)$/.test(e.paragraph))).toBe(false)
    expect(
      NH_RTK_EXEMPTIONS.filter((e) => e.paragraph.startsWith('X')).map((e) => e.paragraph),
    ).toEqual(['X', 'XI', 'XII', 'XIII'])
  })

  it('names the exemptions people cite most in plain words', () => {
    const label = (p: string) => NH_RTK_EXEMPTIONS.find((e) => e.paragraph === p)?.label
    expect(label('I')).toBe('Grand and petit jury records')
    expect(label('XII')).toBe('Attorney-client privileged communications and attorney work product')
  })

  it('the request start events have plain labels', () => {
    expect(START_EVENT_LABELS.rtk_request_received).toBe('Request received')
    expect(START_EVENT_LABELS.rtk_time_statement).toBe('Time statement made')
  })
})
