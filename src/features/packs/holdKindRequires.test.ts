import { describe, expect, it } from 'vitest'
import { PackManifestSchema } from '@/features/packs/schema'
import { withHoldKinds } from '@/test/packs/xx/phaseFourFields'

function issuesOf(manifest: unknown): string[] {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message)
}

describe('a hold kind placement condition', () => {
  it('refuses an event no transition emits', () =>
    expect(
      issuesOf(
        withHoldKinds([
          {
            key: 'xx.peril_stay',
            label: 'Stay pending appeal',
            requires: { fact: 'event', event: 'xx.peril_certifed', occurred: false },
          },
        ]),
      ),
    ).toContainEqual(
      expect.stringMatching(/^holdKind xx\.peril_stay: requires condition .*xx\.peril_certifed/),
    ))

  it('refuses a determination the pack does not declare', () =>
    expect(
      issuesOf(
        withHoldKinds([
          {
            key: 'xx.peril_stay',
            label: 'Stay pending appeal',
            requires: { fact: 'determination', key: 'xx.no_such', is: true },
          },
        ]),
      ),
    ).toContainEqual(
      'holdKind xx.peril_stay: requires condition names determination xx.no_such, which the pack does not declare',
    ))
})
