import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { type Lifecycle, type PackManifest, PackManifestSchema } from '@/features/packs/schema'
import { XX_LIFECYCLE, XX_SR_CLASSIFICATION_KEY } from '@/test/packs/xx/lifecycle'
import { mapTransition, xxLifecycleWith } from '@/test/packs/xx/lifecycleVariants'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

const L = 'lifecycle xx.review_process@1:'
const XX_EVENTS = XX_LIFECYCLE.manifest.events ?? []
const XX_SWITCHES = XX_LIFECYCLE.manifest.switches ?? []
const KEEP = (l: Lifecycle) => l

function classificationWith(patch: Record<string, unknown>): PackManifest['classifications'] {
  return XX_LIFECYCLE.manifest.classifications.map((c) =>
    c.key === XX_SR_CLASSIFICATION_KEY ? { ...c, ...patch } : c,
  )
}

function classificationsBinding(keys: string[]): PackManifest['classifications'] {
  return classificationWith({ mandatoryRuleKeys: keys })
}

describe('lifecycle reference checks', () => {
  it('accepts the xx lifecycle', () => expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([]))

  it.each(['nh', 'me', 'ky'])('adds no issue to the %s pack', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))

  it.each([
    [
      mapTransition('take_up', { actors: ['clerk'] }),
      {},
      `${L} transition take_up names undeclared actor clerk`,
    ],
    [
      (l: Lifecycle) => ({
        ...l,
        states: l.states.map((s) =>
          s.key === 'before_land_board' ? { ...s, authority: 'clerk' } : s,
        ),
      }),
      {},
      `${L} state before_land_board names undeclared authority clerk`,
    ],
    [
      mapTransition('grant_by_silence', { actors: ['operation_of_law', 'official'] }),
      {},
      `${L} transition grant_by_silence fires by operation of law and its actors must be exactly operation_of_law`,
    ],
    [
      mapTransition('take_up', { actors: ['operation_of_law'] }),
      {},
      `${L} transition take_up names operation_of_law without operationOfLaw`,
    ],
    [
      mapTransition('extend_review', { requiresSwitch: 'xx.nope' }),
      {},
      `${L} transition extend_review requires undeclared switch xx.nope`,
    ],
    [
      mapTransition('take_up', { emits: ['received'] }),
      {},
      `${L} transition take_up emits reserved event received`,
    ],
    [
      mapTransition('take_up', { emits: ['xx.nope'] }),
      {},
      `${L} transition take_up emits undeclared event xx.nope`,
    ],
    [
      mapTransition('decide', { outcomeEmits: { grant: ['xx.nope'] } }),
      {},
      `${L} transition decide emits undeclared event xx.nope`,
    ],
    [
      mapTransition('decide', { outcomeEmits: { deny: ['decided'] } }),
      {},
      `${L} transition decide emits reserved event decided`,
    ],
    [
      mapTransition('take_up', { when: { fact: 'switch', key: 'xx.nope', is: true } }),
      {},
      `${L} transition take_up condition names undeclared switch xx.nope`,
    ],
    [
      mapTransition('take_up', { when: { fact: 'clock', clock: 'xx.nope', status: 'running' } }),
      {},
      `${L} transition take_up condition names clock xx.nope, which is not a clock rule`,
    ],
    [
      mapTransition('take_up', { when: { fact: 'event', event: 'xx.nope', occurred: true } }),
      {},
      `${L} transition take_up condition names event xx.nope, which nothing emits`,
    ],
    [
      mapTransition('decide', { citation: undefined }),
      {},
      `${L} transition decide has legal effect and needs a citation`,
    ],
    [
      KEEP,
      { events: [...XX_EVENTS, { key: 'review_closed', label: 'Closed' }] },
      'event review_closed must carry the pack prefix xx.',
    ],
    [
      KEEP,
      { events: [...XX_EVENTS, { key: 'xx.unused', label: 'Unused' }] },
      'event xx.unused is emitted by no transition',
    ],
    [
      KEEP,
      { switches: [...XX_SWITCHES, { key: 'silence', label: 'S', default: true }] },
      'switch silence must carry the pack prefix xx.',
    ],
    [
      KEEP,
      { lifecycleRoles: [{ key: 'land_board', label: 'Board' }] },
      'lifecycle role land_board collides with a board type or reserved actor',
    ],
    [KEEP, { events: [...XX_EVENTS, XX_EVENTS[0]!] }, 'duplicate event xx.review_opened'],
  ])('refuses %#', (change, manifest, message) =>
    expect(issuesOf(xxLifecycleWith(change, manifest).manifest)).toContain(message))

  it('lets an administrative close go without a citation', () =>
    expect(
      issuesOf(xxLifecycleWith(mapTransition('abandon', { citation: undefined })).manifest),
    ).toEqual([]))

  it('asks a citation of a move into a denied state', () => {
    const pack = xxLifecycleWith((l) =>
      mapTransition('abandon', { citation: undefined })({
        ...l,
        states: l.states.map((s) =>
          s.key === 'abandoned' ? { ...s, category: 'closed_denied' } : s,
        ),
      }),
    )
    expect(issuesOf(pack.manifest)).toContain(
      `${L} transition abandon has legal effect and needs a citation`,
    )
  })

  it('lets a decision cite the town rule', () =>
    expect(
      issuesOf(
        xxLifecycleWith(mapTransition('decide', { citation: { label: 'Town rule', url: null } }))
          .manifest,
      ),
    ).toEqual([]))

  it('asks a url of a statutory citation on a decision', () =>
    expect(
      issuesOf(
        xxLifecycleWith(
          mapTransition('decide', { citation: { label: 'Vellmora Permit Act 5', url: null } }),
        ).manifest,
      ),
    ).toContain(
      `${L} transition decide cites Vellmora Permit Act 5 without a url; only the town rule may omit one`,
    ))

  it('asks a url of a move that fires by operation of law', () =>
    expect(
      issuesOf(
        xxLifecycleWith(
          mapTransition('grant_by_silence', { citation: { label: 'Town rule', url: null } }),
        ).manifest,
      ),
    ).toContain(
      `${L} transition grant_by_silence fires by law or reopens and needs a citation with a url`,
    ))

  it('lets a transition emit a legacy engine event', () =>
    expect(
      issuesOf(
        xxLifecycleWith(
          mapTransition('take_up', { emits: ['xx.review_opened', 'application_completed'] }),
        ).manifest,
      ),
    ).toEqual([]))

  it('counts an outcome-keyed event as emitted', () => {
    const pack = xxLifecycleWith(
      mapTransition('grant_by_silence', {
        emits: [],
        outcomeEmits: { grant: ['xx.granted_by_silence'] },
      }),
    )
    expect(issuesOf(pack.manifest)).toEqual([])
  })

  it('refuses an emitted event nothing uses', () => {
    const rules = XX_LIFECYCLE.manifest.rules.filter((r) => r.key !== 'xx.sr.court_window')
    const pack = xxLifecycleWith(KEEP, {
      rules,
      classifications: classificationsBinding(['xx.sr.decision', 'xx.sr.record_grant']),
    })
    expect(issuesOf(pack.manifest)).toContain('event xx.granted_by_silence is used by nothing')
  })

  it('refuses a classification naming an unknown lifecycle', () =>
    expect(
      issuesOf(
        xxLifecycleWith(KEEP, { classifications: classificationWith({ lifecycleKey: 'xx.nope' }) })
          .manifest,
      ),
    ).toContain('classification xx.site_review names undeclared lifecycle xx.nope'))

  it('refuses an application classification naming another kind of lifecycle', () =>
    expect(issuesOf(xxLifecycleWith((l) => ({ ...l, caseKind: 'citation' })).manifest)).toContain(
      'classification xx.site_review names lifecycle xx.review_process, which is not an application lifecycle',
    ))

  it('refuses a lifecycle clock the classification does not bind', () =>
    expect(
      issuesOf(
        xxLifecycleWith(KEEP, {
          classifications: classificationsBinding(['xx.sr.decision', 'xx.sr.court_window']),
        }).manifest,
      ),
    ).toContain(
      'lifecycle xx.review_process@1 uses clock xx.sr.record_grant, which classification xx.site_review does not bind',
    ))
})
