import path from 'node:path'
import { expect, it } from 'vitest'
import { filesMatching, yamlFilesMatching } from '@/test/sourceScan'

const ROOT = path.resolve(__dirname, '../../..')
const ROOTS = ['src', 'packs', 'scripts'].map((dir) => path.join(ROOT, dir))

const CORE_NAMES =
  /\b(transitionApplication|applyTransition|isTransitionAllowed|CORE_TRANSITIONS|CORE_STATES|STATE_LABELS|stopRunningClocks|fireAutomaticOutcomes|markDecisionClocksMet|coreEquivalentOf|coreStatusOf|CORE_STATE_CATEGORY)\b/

it('has no core state machine left', async () =>
  expect(await filesMatching(ROOTS, CORE_NAMES)).toEqual([]))

it('has no core state machine name in pack data', async () =>
  expect(await yamlFilesMatching([path.join(ROOT, 'packs')], CORE_NAMES)).toEqual([]))
