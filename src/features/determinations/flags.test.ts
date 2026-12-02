import { describe, expect, it } from 'vitest'
import { recipientRolesFor } from '@/features/abutters/roles'
import { neededDeterminations } from '@/features/determinations/flags'
import { applies } from '@/features/notices/requirementsFor'
import { loadPack } from '@/features/packs/loadPack'
import { packById, withPackForTest } from '@/features/packs/registry'
import { type NoticeRequirementRule, PackManifestSchema } from '@/features/packs/schema'
import { xxWetlandLeadPack } from '@/test/packs/xx/wetlandLead'

describe('conditions read pack determinations', () => {
  const noticeRule = (key: string) =>
    loadPack().rules.find((r) => r.key === key) as NoticeRequirementRule
  const classification = (key: string) => loadPack().classifications.find((c) => c.key === key)!

  it('applies a requirement only when its determination is satisfied', () =>
    withPackForTest(packById('nh'), () => {
      const rule = noticeRule('nh.pb.notice_req.des')
      expect(applies(rule, { 'nh.des_proximity': true })).toBe(true)
      expect(applies(rule, { 'nh.des_proximity': false })).toBe(false)
      expect(applies(rule, {})).toBe(false)
    }))

  it('needs the regional impact answer before any before-hearing notice, and nothing else unasked', () =>
    withPackForTest(packById('nh'), () => {
      expect(neededDeterminations([], 'before_hearing')).toEqual(['nh.regional_impact'])
      expect(neededDeterminations([noticeRule('nh.pb.notice_req.des')], 'before_hearing')).toEqual([
        'nh.des_proximity',
        'nh.regional_impact',
      ])
      expect(neededDeterminations([], 'on_receipt')).toEqual([])
    }))

  it('needs the determination a notice lead length depends on', () =>
    withPackForTest(xxWetlandLeadPack(), () => {
      const mail = noticeRule('xx.zba.notice.mail')
      expect(neededDeterminations([mail], 'before_hearing')).toEqual(['xx.wetland_buffer'])
      expect(neededDeterminations([mail], 'on_receipt')).toEqual([])
    }))

  it('needs nothing in Maine before the hearing and the source water answer on receipt', () =>
    withPackForTest(packById('me'), () => {
      expect(neededDeterminations([], 'before_hearing')).toEqual([])
      expect(
        neededDeterminations([noticeRule('me.pb.notice.receipt_water')], 'on_receipt'),
      ).toEqual(['me.source_water'])
    }))

  it('adds conditional recipients only for satisfied determinations', () =>
    withPackForTest(packById('nh'), () => {
      const spec = classification('nh.pb_site_plan').abutters!
      const roles = recipientRolesFor(spec, {
        'nh.regional_impact': true,
        'nh.des_proximity': null,
      })
      expect(roles).toContain('affected_municipality')
      expect(roles).not.toContain('nh_des')
    }))

  it('refuses an onlyWhen that names an undeclared determination', () => {
    const data = packById('nh').manifest
    const rules = data.rules.map((r) =>
      r.key === 'nh.pb.notice_req.des' ? { ...r, onlyWhen: 'nh.nowhere' } : r,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, rules }).error?.issues.map((i) => i.message),
    ).toContain(
      'notice_requirement nh.pb.notice_req.des onlyWhen nh.nowhere is not a declared determination',
    )
  })

  it('refuses a conditional role that waits on an undeclared determination', () => {
    const data = packById('nh').manifest
    const classifications = data.classifications.map((c) =>
      c.key === 'nh.pb_site_plan' && c.abutters !== null
        ? {
            ...c,
            abutters: {
              ...c.abutters,
              conditionalRoles: [{ role: 'nh_des' as const, when: 'nh.nowhere' }],
            },
          }
        : c,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, classifications }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      'classification nh.pb_site_plan conditional role nh_des waits on nh.nowhere, which is not a declared determination',
    )
  })
})
