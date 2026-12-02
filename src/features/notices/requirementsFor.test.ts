import { describe, expect, it } from 'vitest'
import { applies, requirementsFor } from '@/features/notices/requirementsFor'
import { localOptionManifestIssues } from '@/features/packs/localOptionChecks'
import { classificationOf } from '@/features/packs/probes/probe'
import { withPackForTest } from '@/features/packs/registry'
import type { NoticeRequirementRule, StatePack } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_OPTION_NOTICE, XX_OPTION_NOTICE_RULE } from '@/test/packs/xx/optionNotice'
import { xxWetlandPack } from '@/test/packs/xx/wetland'

const keys = (classification: string, regionalImpact: boolean, desWithin: boolean) =>
  requirementsFor(classificationOf(classification), {
    'nh.regional_impact': regionalImpact,
    'nh.des_proximity': desWithin,
  }).map((r) => r.key)

describe('requirementsFor', () => {
  it('a site plan with no flags needs verified mail and public notice', () => {
    expect(keys('nh.pb_site_plan', false, false)).toEqual([
      'nh.pb.notice_req.mail',
      'nh.pb.notice_req.public',
    ])
  })

  it('regional impact and DES proximity add their items', () => {
    expect(keys('nh.pb_site_plan', true, true)).toEqual([
      'nh.pb.notice_req.mail',
      'nh.pb.notice_req.des',
      'nh.pb.notice_req.public',
      'nh.ri.notice_req.certified',
    ])
  })

  it('a variance needs mail and newspaper, plus certified on regional impact', () => {
    expect(keys('nh.zba_variance', false, false)).toEqual([
      'nh.zba.notice_req.mail',
      'nh.zba.notice_req.newspaper',
    ])
    expect(keys('nh.zba_variance', true, false)).toContain('nh.ri.notice_req.certified')
  })

  it('a building permit needs no hearing notice', () => {
    expect(keys('nh.building_permit', true, true)).toEqual([])
  })
})

function withUnconditionalSecondVersion(): StatePack {
  const base = xxWetlandPack()
  const first = base.manifest.rules.find((r) => r.key === 'xx.zba.notice.wetland')
  if (first?.kind !== 'notice_requirement') throw new Error('wetland notice')
  const { onlyWhen: _removed, ...rest } = first
  const second: NoticeRequirementRule = { ...rest, version: 2 }
  return { ...base, manifest: { ...base.manifest, rules: [...base.manifest.rules, second] } }
}

describe('requirementsFor with two versions of a rule', () => {
  it('reads the highest version of each key', () =>
    withPackForTest(withUnconditionalSecondVersion(), () => {
      expect(
        requirementsFor(classificationOf('xx.board_variance'), { 'xx.wetland_buffer': false }).map(
          (r) => `${r.key}@${r.version}`,
        ),
      ).toEqual(['xx.zba.notice.mail@1', 'xx.zba.notice.wetland@2'])
    }))
})

describe('appliesWhen on a notice requirement', () => {
  const MAIL = XX_PACK.manifest.rules.find((r) => r.key === 'xx.zba.notice.mail')
  const FLAGS = { 'xx.wetland_buffer': true }

  it('a rule with no appliesWhen applies under any options', () => {
    if (MAIL?.kind !== 'notice_requirement') throw new Error('mail')
    expect(applies(MAIL, {}, 'before_hearing', { 'xx.permits_issued': false })).toBe(true)
    expect(applies(MAIL, {}, 'before_hearing')).toBe(true)
  })

  it('follows the option, and falls back to the pack default for an absent key', () =>
    withPackForTest(XX_OPTION_NOTICE, () => {
      const rule = XX_OPTION_NOTICE_RULE
      expect(applies(rule, FLAGS, 'before_hearing', { 'xx.permits_issued': true })).toBe(true)
      expect(applies(rule, FLAGS, 'before_hearing', { 'xx.permits_issued': false })).toBe(false)
      expect(applies(rule, FLAGS, 'before_hearing', {})).toBe(true)
      expect(applies(rule, FLAGS, 'before_hearing')).toBe(true)
    }))

  it('filters requirementsFor by the options', () =>
    withPackForTest(XX_OPTION_NOTICE, () => {
      const variance = classificationOf('xx.board_variance')
      const under = (permits: boolean) =>
        requirementsFor(variance, FLAGS, 'before_hearing', { 'xx.permits_issued': permits }).map(
          (r) => r.key,
        )
      expect(under(true)).toContain('xx.opt.notice')
      expect(under(false)).not.toContain('xx.opt.notice')
    }))

  it('names an unknown option on a notice requirement', () => {
    const issues = (appliesWhen: NoticeRequirementRule['appliesWhen']) =>
      localOptionManifestIssues({
        ...XX_OPTION_NOTICE.manifest,
        rules: [...XX_PACK.manifest.rules, { ...XX_OPTION_NOTICE_RULE, appliesWhen }],
      })
    expect(issues({ option: 'nope', is: true })).toContain(
      'notice_requirement xx.opt.notice appliesWhen names unknown option nope',
    )
    expect(issues({ option: 'xx.permits_issued', in: ['a'] })).toEqual([
      'notice_requirement xx.opt.notice appliesWhen uses in on on_off option xx.permits_issued',
    ])
    expect(issues({ option: 'xx.permits_issued', is: true })).toEqual([])
  })
})
