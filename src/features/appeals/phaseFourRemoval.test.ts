import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MOVE_PURPOSES } from '@/features/lifecycle/purposes'
import { AppealRouteSchema } from '@/features/packs/schema/appealRoutes'
import { XX_CITATION } from '@/test/packs/xx/phaseFourFields'
import { filesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../..')

async function matching(roots: string[], pattern: RegExp): Promise<string[]> {
  const hits = await filesMatching(
    roots.map((r) => path.join(ROOT, r)),
    pattern,
  )
  return hits.map((f) => path.relative(ROOT, f))
}

describe('the phase 4 removal', () => {
  it('has no suspension state, old appeal path or reliance table left', async () =>
    expect(
      await matching(
        ['src', 'packs', 'e2e'],
        /\b(reliance_links|relianceLinks|finalApprovalOn|appeal_of_issuance|appealSuspends|SUSPENDING_EFFECT|linkPetitionToMove|isSuspensionState|tollStoppedClocks)\b/,
      ),
    ).toEqual([]))

  it('keeps the suspension rule value only in the rule schema and the NH rule', async () =>
    expect(await matching(['src', 'packs'], /suspend_on_appeal_of_issuance/)).toEqual([
      'packs/nh/rules/appeals.ts',
      'src/features/packs/schema/rules.ts',
    ]))

  it('requires a lifecycle on every route', () =>
    expect(
      AppealRouteSchema.safeParse({
        key: 'xx.legacy',
        label: 'Legacy',
        from: { node: 'administrative_decision' },
        node: 'board_appeal',
        windowRuleKey: null,
        citation: XX_CITATION,
      }).success,
    ).toBe(false))

  it('has no suspend or resume purpose', () =>
    expect(MOVE_PURPOSES).not.toEqual(expect.arrayContaining(['suspend', 'resume'])))
})
