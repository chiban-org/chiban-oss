import { describe, expect, it } from 'vitest'
import { requirementsFor } from '@/features/notices/requirementsFor'
import { classificationOf } from '@/features/packs/probes/probe'
import { withPackForTest } from '@/features/packs/registry'
import type { NoticeRequirementRule, StatePack } from '@/features/packs/schema'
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
