import path from 'node:path'
import { expect, it } from 'vitest'
import { filesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../..')
const ROOTS = ['src', 'packs', 'scripts'].map((dir) => path.join(ROOT, dir))

it('has no core state machine left', async () =>
  expect(
    await filesMatching(
      ROOTS,
      /\b(transitionApplication|applyTransition|isTransitionAllowed|CORE_TRANSITIONS|CORE_STATES|STATE_LABELS|stopRunningClocks|fireAutomaticOutcomes|markDecisionClocksMet|coreEquivalentOf|coreStatusOf|CORE_STATE_CATEGORY)\b/,
    ),
  ).toEqual([]))
