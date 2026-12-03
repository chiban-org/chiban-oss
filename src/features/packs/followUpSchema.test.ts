import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { type ClockRule, PackManifestSchema } from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'
import { XX_CERTIFICATE_KEY, XX_FOLLOW_UPS } from '@/test/packs/xx/followUps'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

function withCertificate(patch: Partial<ClockRule>) {
  const manifest = XX_FOLLOW_UPS.manifest
  return {
    ...manifest,
    rules: manifest.rules.map((r) =>
      r.key === XX_CERTIFICATE_KEY && r.kind === 'clock' ? { ...r, ...patch } : r,
    ),
  }
}

const SHAPE =
  'role rules.restrictionCertificate names xx.follow.certificate, which must be an action_due clock started by final_action_taken'

describe('follow-up roles in the manifest', () => {
  it('accepts the follow-up variant and the nh, me, xx manifests', () => {
    expect(issuesOf(XX_FOLLOW_UPS.manifest)).toEqual([])
    for (const pack of [packById('nh'), packById('me'), XX_PACK]) {
      expect(issuesOf(pack.manifest)).toEqual([])
    }
  })

  it('nh and me declare no follow-up roles and no restriction fee', () => {
    for (const id of ['nh', 'me'] as const) {
      const pack = packById(id)
      expect(pack.manifest.roles.rules.restrictionCertificate).toBeNull()
      expect(pack.manifest.roles.rules.officialMapUpdate).toBeNull()
      expect(pack.restrictionFee).toBeNull()
    }
  })

  it('refuses a follow-up role on a clock that is not action_due from final_action_taken', () => {
    expect(issuesOf(withCertificate({ startEvent: 'board_vote' }))).toContain(SHAPE)
    expect(issuesOf(withCertificate({ clockType: 'filing_window' }))).toContain(SHAPE)
  })

  it('refuses a follow-up role not cancelled by final_action_taken', () => {
    expect(issuesOf(withCertificate({ cancelledBy: undefined }))).toContain(
      'role rules.restrictionCertificate names xx.follow.certificate, which must be cancelled by final_action_taken so a later final action restarts it',
    )
  })

  it('refuses a follow-up role with a consequence other than none_stated', () => {
    expect(issuesOf(withCertificate({ consequence: { kind: 'lapse', text: 'x' } }))).toContain(
      'role rules.restrictionCertificate names xx.follow.certificate, which must state no consequence (none_stated)',
    )
  })

  it('refuses a follow-up role met by deciding', () => {
    expect(issuesOf(withCertificate({ satisfiedByDecision: true }))).toContain(
      'role rules.restrictionCertificate names xx.follow.certificate, which must not be met by a decision',
    )
  })
})
