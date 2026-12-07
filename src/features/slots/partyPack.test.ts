import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import type { LifecycleTransition } from '@/features/packs/schema/lifecycle'
import { XX_PARTY_SLOTS, XX_PROVIDER_PERMIT } from '@/test/packs/xx/partySlots'

const L = `lifecycle ${XX_PROVIDER_PERMIT}@1:`

function issuesOf(
  effect: Record<string, unknown>,
  action: LifecycleTransition['action'] = { type: 'party_binding' },
): string[] {
  const manifest = {
    ...XX_PARTY_SLOTS.manifest,
    lifecycles: (XX_PARTY_SLOTS.manifest.lifecycles ?? []).map((l) =>
      l.key !== XX_PROVIDER_PERMIT
        ? l
        : {
            ...l,
            transitions: l.transitions.map(
              (t): LifecycleTransition =>
                t.key === 'elect_provider'
                  ? { ...t, action, effects: [{ type: 'bind_slot', ...effect }] }
                  : t,
            ),
          },
    ),
  }
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('the bind_slot effect in a pack', () => {
  it('accepts a slot the pack declares, bound the way the pack binds it', () =>
    expect(issuesOf({ slot: 'xx.private_review', source: 'party_election' })).toEqual([]))

  it('refuses a slot the pack does not declare', () =>
    expect(issuesOf({ slot: 'xx.nope', source: 'party_election' })).toEqual([
      `${L} transition elect_provider effect bind_slot names slot xx.nope, which the pack does not declare`,
    ]))

  it('refuses a source the slot is not bound by', () =>
    expect(issuesOf({ slot: 'xx.private_review', source: 'agreement' })).toEqual([
      `${L} transition elect_provider effect bind_slot binds xx.private_review by agreement, which the pack binds by party_election`,
    ]))

  it('refuses binding a party slot on any step but party_binding', () =>
    expect(
      issuesOf({ slot: 'xx.private_review', source: 'party_election' }, { type: 'staff_action' }),
    ).toEqual([
      `${L} transition elect_provider effect bind_slot binds xx.private_review on a staff_action step; only a party_binding step records the party`,
    ]))
})
