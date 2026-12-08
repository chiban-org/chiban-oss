import { describe, expect, it } from 'vitest'
import type { LifecycleTransition, PackManifest } from '@/features/packs/schema'
import { issuesOf } from './helpers'
import { XX_CERTIFICATES, XX_DEEMED_CERTIFICATE } from './stepsCertificate'
import { XX_ITEMISED } from './stepsItemised'
import { XX_NOTICES } from './stepsNotice'
import { XX_OFFERS } from './stepsOffer'

const manifest = XX_ITEMISED.manifest
const where = 'Lifecycle xx.review_process@1 move respond'

function withRespond(patch: Partial<LifecycleTransition>): PackManifest {
  return {
    ...manifest,
    lifecycles: (manifest.lifecycles ?? []).map((l) => ({
      ...l,
      transitions: l.transitions.map((t) => (t.key === 'respond' ? { ...t, ...patch } : t)),
    })),
  }
}

describe('the steps vocabulary checks', () => {
  it('accepts the itemised fixture', () => expect(issuesOf(manifest)).toEqual([]))

  it('needs the cover effect beside coversEmits, and coversEmits beside the effect', () => {
    expect(issuesOf(withRespond({ effects: [] }))).toContain(
      `${where} declares coversEmits without the emit_if_covered effect.`,
    )
    expect(
      issuesOf(
        withRespond({
          itemised: [
            {
              field: 'addressed',
              label: 'Items addressed',
              from: { transition: 'disapprove', field: 'reasons', mode: 'subset' },
            },
          ],
        }),
      ),
    ).toContain(`${where} runs emit_if_covered but no itemised field declares coversEmits.`)
  })

  it('refuses an itemised field the move does not hold, and an unknown earlier move', () => {
    const itemised = (field: string, transition: string) => [
      { field, label: 'Items', from: { transition, field: 'reasons', mode: 'subset' as const } },
    ]
    expect(
      issuesOf(withRespond({ effects: [], itemised: itemised('missing', 'disapprove') })),
    ).toContain(`${where} itemises missing, which is not a textarea field of the move.`)
    expect(
      issuesOf(withRespond({ effects: [], itemised: itemised('addressed', 'nowhere') })),
    ).toContain(`${where} itemises against move nowhere, which the lifecycle does not declare.`)
  })

  it('needs each certificate a move issues declared once, with its own prefix', () => {
    const m = XX_CERTIFICATES.manifest
    expect(issuesOf(m)).toEqual([])
    const [kind] = m.certificateKinds ?? []
    if (kind === undefined) throw new TypeError('the fixture declares a certificate kind')
    expect(issuesOf({ ...m, certificateKinds: [kind, kind] })).toEqual(
      expect.arrayContaining([
        `Certificate kind ${XX_DEEMED_CERTIFICATE} is declared twice.`,
        'Certificate number prefix XC is used by more than one certificate kind.',
      ]),
    )
    expect(issuesOf({ ...m, certificateKinds: [] })).toContain(
      `Lifecycle xx.review_process@1 move certify issues certificate ${XX_DEEMED_CERTIFICATE}, which the pack does not declare.`,
    )
  })

  it('keeps the earlier move an itemised list names in a newer version', () => {
    const lifecycles = manifest.lifecycles ?? []
    const review = lifecycles.find((l) => l.key === 'xx.review_process')
    if (review === undefined) throw new TypeError('the fixture has the review lifecycle')
    const newer = {
      ...review,
      version: 2,
      transitions: review.transitions.filter((t) => !['disapprove', 'respond'].includes(t.key)),
    }
    expect(issuesOf({ ...manifest, lifecycles: [...lifecycles, newer] })).toContain(
      'lifecycle xx.review_process@2: drops transition disapprove, which version 1 names in the itemised addressed of respond',
    )
  })

  it('refuses a notice that reads an event nothing emits', () => {
    const m = XX_NOTICES.manifest
    const misspelt = {
      ...m,
      lifecycles: (m.lifecycles ?? []).map((l) => ({
        ...l,
        transitions: l.transitions.map((t) =>
          t.key === 'post_site_notice'
            ? {
                ...t,
                action: {
                  type: 'notice' as const,
                  postIssuance: { after: 'xx.misspelt', withinDays: 20 },
                },
              }
            : t,
        ),
      })),
    }
    expect(issuesOf(m)).toEqual([])
    expect(issuesOf(misspelt).join('\n')).toContain('xx.misspelt')
  })

  it('needs an offer response to choose from an offer move', () => {
    const m = XX_OFFERS.manifest
    const respondWith = (itemised: LifecycleTransition['itemised']) => ({
      ...m,
      lifecycles: (m.lifecycles ?? []).map((l) => ({
        ...l,
        transitions: l.transitions.map((t) => (t.key === 'answer_offer' ? { ...t, itemised } : t)),
      })),
    })
    const at = 'Lifecycle xx.review_process@1 move answer_offer'
    const needs = `${at} records accepted_option without itemising it as a choice from an offer move.`
    expect(issuesOf(m)).toEqual([])
    expect(issuesOf(respondWith(undefined))).toContain(needs)
    expect(
      issuesOf(
        respondWith([
          {
            field: 'accepted_option',
            label: 'Option accepted',
            from: { transition: 'answer_offer', field: 'accepted_option', mode: 'choice' },
          },
        ]),
      ),
    ).toContain(needs)
  })
})
