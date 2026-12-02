import { describe, expect, it } from 'vitest'
import { regionalSectionLine } from '@/app/(staff)/staff/notice-contacts/ContactSections'
import { activityPhrase } from '@/features/applications/activityPhrase'
import { EMPTY_REGIONAL_CONTACTS } from '@/features/boards/regionalContactsSchema'
import { proximityDetermination } from '@/features/determinations/declared'
import { packById, withPackForTest } from '@/features/packs/registry'
import { PackManifestSchema, type StatePack } from '@/features/packs/schema'
import { contactLines } from '@/features/rosters/rosterView'
import { XX_PACK } from '@/test/packs/xx'
import { agencyFor, packAgencies, proximityAgency } from './agencies'
import { recipientRoleLabel } from './recipientRoleLabels'
import { ENGINE_RECIPIENT_ROLES } from './roles'

describe('agency recipients', () => {
  it('keeps nh_des out of the engine roles', () => {
    expect(ENGINE_RECIPIENT_ROLES).not.toContain('nh_des')
  })

  it('labels the NH agency from the pack', () =>
    withPackForTest(packById('nh'), () => {
      expect(recipientRoleLabel('nh_des')).toBe('NH Department of Environmental Services')
      expect(proximityAgency()?.shortLabel).toBe('NH DES')
      expect(agencyFor('nh_des')?.shortLabel).toBe('NH DES')
      expect(agencyFor('me_dep')).toBeNull()
      expect(packAgencies().map((a) => a.key)).toEqual(['nh_des'])
    }))

  it('words the Maine contacts without a proximity distance', () =>
    withPackForTest(packById('me'), () => {
      expect(regionalSectionLine()).toBe(
        'Regional contacts are used only when an application has regional impact. The Maine DEP address is used on any notice that names Maine DEP.',
      )
      expect(recipientRoleLabel('me_dep')).toBe('Maine Department of Environmental Protection')
    }))

  it('reads grammatically for NH, Maine and xx in every sentence that names the agency', () => {
    const wording = (pack: StatePack) =>
      withPackForTest(pack, () => ({
        activity: activityPhrase('board.des_determination.record', {}),
        section: regionalSectionLine(),
        roster: contactLines(EMPTY_REGIONAL_CONTACTS).map((c) => c.role),
      }))
    expect(wording(packById('nh'))).toEqual({
      activity: 'Recorded the NH DES determination',
      section:
        'Used only when an application has regional impact or is within 500 feet under NH DES rules.',
      roster: ['Regional planning commission', 'Affected municipalities', 'NH DES'],
    })
    expect(wording(packById('me')).activity).toBe('Recorded the Maine DEP determination')
    expect(wording(packById('me')).roster[2]).toBe('Maine DEP')
    expect(wording(XX_PACK)).toEqual({
      activity: 'Recorded the Water Office determination',
      section:
        'Regional contacts are used only when an application has regional impact. The Water Office address is used on any notice that names Water Office.',
      roster: ['Regional planning commission', 'Affected municipalities', 'Water Office'],
    })
  })

  it('refuses a notice requirement naming an undeclared agency', () => {
    const data = packById('nh').manifest
    const rules = data.rules.map((r) =>
      r.key === 'nh.pb.notice_req.des' && r.kind === 'notice_requirement'
        ? { ...r, recipients: { roles: ['nh_dex'] } }
        : r,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, rules }).error?.issues.map((i) => i.message),
    ).toContain(
      'notice_requirement nh.pb.notice_req.des names recipient role nh_dex, which is neither an engine role nor a declared agency',
    )
  })

  it('refuses a classification naming an undeclared agency', () => {
    const data = packById('nh').manifest
    const classifications = data.classifications.map((c) =>
      c.key === 'nh.pb_site_plan' && c.abutters !== null
        ? { ...c, abutters: { ...c.abutters, roles: [...c.abutters.roles, 'nh_dex'] } }
        : c,
    )
    expect(
      PackManifestSchema.safeParse({ ...data, classifications }).error?.issues.map(
        (i) => i.message,
      ),
    ).toContain(
      'classification nh.pb_site_plan names recipient role nh_dex, which is neither an engine role nor a declared agency',
    )
  })

  it('refuses a proximity rule naming an undeclared agency', () => {
    const data = packById('nh').manifest
    const rules = data.rules.map((r) =>
      r.kind === 'proximity' ? { ...r, recipientRole: 'nh_dex' } : r,
    )
    const key = data.rules.find((r) => r.kind === 'proximity')!.key
    expect(
      PackManifestSchema.safeParse({ ...data, rules }).error?.issues.map((i) => i.message),
    ).toContain(`proximity ${key} recipient nh_dex is not a declared agency`)
  })
})

function nhWithSecondProximityVersion(): StatePack {
  const nh = packById('nh')
  const first = nh.manifest.rules.find((r) => r.kind === 'proximity')
  if (first?.kind !== 'proximity') throw new TypeError('the NH proximity rule')
  const second = { ...first, version: 2, recipientRole: 'water_office', distanceFt: 1000 }
  return {
    ...nh,
    manifest: {
      ...nh.manifest,
      agencyRecipients: [
        ...nh.manifest.agencyRecipients,
        { key: 'water_office', label: 'Vellmora Water Office', shortLabel: 'Water Office' },
      ],
      rules: [...nh.manifest.rules, second],
    },
  }
}

describe('the proximity agency', () => {
  it('follows the proximity rule version the determination workflow uses', () =>
    withPackForTest(nhWithSecondProximityVersion(), () => {
      expect(proximityDetermination()?.rule).toMatchObject({
        version: 2,
        recipientRole: 'water_office',
      })
      expect(proximityAgency()?.key).toBe('water_office')
      expect(regionalSectionLine()).toBe(
        'Used only when an application has regional impact or is within 1000 feet under Water Office rules.',
      )
    }))
})

describe('the regional contacts line for a pack without a proximity rule', () => {
  it('names no distance for an agency and none at all without one', () => {
    const xx = XX_PACK
    const withoutAgency: StatePack = {
      ...xx,
      manifest: { ...xx.manifest, agencyRecipients: [] },
    }
    withPackForTest(withoutAgency, () =>
      expect(regionalSectionLine()).toBe('Used only when an application has regional impact.'),
    )
  })
})
