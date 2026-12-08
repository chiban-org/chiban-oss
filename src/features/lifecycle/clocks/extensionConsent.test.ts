import { describe, expect, it } from 'vitest'
import { packById } from '@/features/packs/registry'
import { XX_LIFECYCLE } from '@/test/packs/xx/lifecycle'
import { XX_EXTENSION_MULTI, XX_MULTI_MOVES } from '@/test/packs/xx/vocabulary/clockExtensionsMulti'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import type { CivilDate } from '@/types/civilDate'
import { consentDocumentIds, consentProblem, revivable } from './extensionConsent'

const d = (s: string) => s as CivilDate
const KIND = {
  key: 'nj_consent',
  label: 'Extension with consents',
  actors: ['official'],
  citation: { label: 'Vellmora Permit Act 18', url: null },
}
const DOC_A = '0b6c6c55-7b0f-4f5c-9e6e-0d9a6a1f0a01'
const DOC_B = '0b6c6c55-7b0f-4f5c-9e6e-0d9a6a1f0a02'

describe('the packs this module reads', () => {
  it('parses the xx lifecycle and the multi-clock variant', () => {
    expect(issuesOf(XX_LIFECYCLE.manifest)).toEqual([])
    expect(issuesOf(XX_EXTENSION_MULTI.manifest)).toEqual([])
  })
  it.each(['nh', 'me', 'ky'])('adds no issue to %s', (id) =>
    expect(issuesOf(packById(id).manifest)).toEqual([]))
})

describe('consent extensions', () => {
  it('needs a consent document from every listed party', () => {
    const kind = { ...KIND, consents: { parties: ['applicant', 'other_local_government'] } }
    expect(consentProblem(kind, { consent_document_applicant: DOC_A })).toBe('consent_missing')
    expect(
      consentProblem(kind, {
        consent_document_applicant: DOC_A,
        consent_document_other_local_government: DOC_B,
      }),
    ).toBeNull()
    expect(
      consentDocumentIds(kind, {
        consent_document_applicant: DOC_A,
        consent_document_other_local_government: DOC_B,
      }),
    ).toEqual([DOC_A, DOC_B])
  })
  it('asks nothing of a kind without consents', () => expect(consentProblem(KIND, {})).toBeNull())
})

describe('revival', () => {
  const kind = { ...KIND, revives: { withinDays: 30 } }
  it('revives a lapsed clock within the window of its lapse', () => {
    expect(revivable(kind, d('2027-03-01'), d('2027-03-20'))).toBe(true)
    expect(revivable(kind, d('2027-03-01'), d('2027-03-31'))).toBe(true)
    expect(revivable(kind, d('2027-03-01'), d('2027-04-05'))).toBe(false)
  })
  it('never revives with a kind that does not say so', () =>
    expect(revivable(KIND, d('2027-03-01'), d('2027-03-02'))).toBe(false))
})

describe('multi-clock extension issues', () => {
  it('refuses a fractional cap named on a clock the pack does not declare', () => {
    const manifest = XX_EXTENSION_MULTI.manifest
    const lifecycles = (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) =>
        t.key === XX_MULTI_MOVES.extendBoth
          ? {
              ...t,
              effects: (t.effects ?? []).map((e) => ({
                ...e,
                capFractionOf: { clock: 'xx.none', numerator: 1, denominator: 4 },
              })),
            }
          : t,
      ),
    }))
    expect(issuesOf({ ...manifest, lifecycles })).toEqual([
      `Lifecycle xx.review_process@1 move ${XX_MULTI_MOVES.extendBoth} caps by clock xx.none, which the pack does not declare.`,
    ])
  })
})
