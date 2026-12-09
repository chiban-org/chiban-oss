import { describe, expect, it } from 'vitest'
import {
  type FactCondition,
  type Lifecycle,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK } from '@/test/packs/xx'

const PUBLISHED = 'xx.case_published'
const TOWN_RULE = { label: 'Town rule', url: null }

const PUBLISHING: Lifecycle = {
  key: 'xx.published_case',
  version: 1,
  caseKind: 'enforcement_case',
  initial: 'a',
  states: [
    { key: 'a', label: 'A', category: 'open' },
    { key: 'b', label: 'B', category: 'closed_other', terminal: true },
  ],
  transitions: [
    {
      key: 'publish',
      label: 'Publish',
      from: 'a',
      to: 'b',
      action: { type: 'staff_action' },
      actors: ['official'],
      emits: [PUBLISHED],
    },
  ],
}

function disclosedWhen(disclosable: FactCondition): PackManifest {
  const m = XX_PACK.manifest
  return {
    ...m,
    lifecycles: [...(m.lifecycles ?? []), PUBLISHING],
    events: [...(m.events ?? []), { key: PUBLISHED, label: 'Case published' }],
    disclosure: [{ caseKind: 'enforcement_case', disclosable, citation: TOWN_RULE }],
  }
}

function issuesOf(manifest: PackManifest): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('disclosure conditions in pack validation', () => {
  it('counts an event a disclosure condition reads as used', () =>
    expect(issuesOf(disclosedWhen({ fact: 'event', event: PUBLISHED, occurred: true }))).toEqual(
      [],
    ))

  it('refuses a disclosure condition naming an event nothing emits', () =>
    expect(
      issuesOf(disclosedWhen({ fact: 'event', event: 'xx.never_emitted', occurred: true })),
    ).toContain(
      'disclosure enforcement_case condition names event xx.never_emitted, which nothing emits',
    ))

  it('refuses a disclosure condition naming an undeclared clock', () =>
    expect(
      issuesOf(disclosedWhen({ fact: 'clock', clock: 'xx.no_such_clock', status: 'running' })),
    ).toContain(
      'disclosure enforcement_case condition names clock xx.no_such_clock, which is not a clock rule',
    ))

  it('refuses a disclosure condition naming an undeclared switch', () =>
    expect(issuesOf(disclosedWhen({ fact: 'switch', key: 'xx.no_switch', is: true }))).toContain(
      'disclosure enforcement_case condition names undeclared switch xx.no_switch',
    ))

  it('refuses an event age read inside a linked case condition', () =>
    expect(
      issuesOf(
        disclosedWhen({
          fact: 'atLeast',
          n: 1,
          of: [
            {
              fact: 'linked',
              link: 'xx.related',
              quantifier: 'none',
              match: {
                qualifies: {
                  fact: 'eventDate',
                  event: PUBLISHED,
                  onOrBefore: { daysBeforeTransition: 30 },
                },
              },
            },
          ],
        }),
      ),
    ).toContain(
      'disclosure enforcement_case condition reads eventDate inside linked.qualifies, which the daily disclosure refresh cannot follow',
    ))

  it('accepts an event age read on the case itself', () =>
    expect(
      issuesOf(
        disclosedWhen({
          fact: 'eventDate',
          event: PUBLISHED,
          onOrBefore: { daysBeforeTransition: 30 },
        }),
      ),
    ).toEqual([]))
})
