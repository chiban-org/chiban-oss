import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { issueCitation } from '@/features/citations/issue'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { setActivePackForTest } from '@/features/packs/registry'
import type { Lifecycle, LifecycleTransition, StatePack } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { manifestIssues } from '@/test/caseLifecycleEdges'
import {
  CITATION_NOW,
  type CitationWorld,
  caseWithFinding,
  citationWorld,
  validInput,
} from '@/test/citationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { FIXTURE_NOW } from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import { XX_CITATION } from '@/test/packs/xx/citation'
import { submitPanelForm } from '@/test/panelForm'

const signal = new AbortController().signal
const RENAMED = 'settled'

function renamed(state: string): string {
  return state === 'resolved' ? RENAMED : state
}

function renameTransition(t: LifecycleTransition): LifecycleTransition {
  const from = Array.isArray(t.from) ? t.from.map(renamed) : renamed(t.from)
  return typeof t.to === 'string' ? { ...t, from, to: renamed(t.to) } : { ...t, from }
}

function withSettledCases(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.caseKind !== 'enforcement_case') return lifecycle
  return {
    ...lifecycle,
    states: lifecycle.states.map((s) => ({ ...s, key: renamed(s.key) })),
    transitions: lifecycle.transitions.map(renameTransition),
  }
}

const XX_SETTLED_CITATION: StatePack = {
  ...XX_CITATION,
  manifest: {
    ...XX_CITATION.manifest,
    lifecycles: (XX_CITATION.manifest.lifecycles ?? []).map(withSettledCases),
  },
}

let handle: TestDb
let store: ObjectStore
let w: CitationWorld

beforeEach(async () => {
  setActivePackForTest(XX_SETTLED_CITATION)
  handle = await makeTestDb()
  store = (await makeTestStore()).store
  w = await citationWorld(handle.db)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('issuing a citation where the pack renames the resolved state', () => {
  it('keeps the variant valid', () => {
    expect(manifestIssues(XX_SETTLED_CITATION.manifest)).toEqual([])
  })

  it('refuses a citation on a case resolved into the renamed state', async () => {
    const { caseId, findingId } = await caseWithFinding(handle.db, w)
    const ref = { kind: 'enforcement_case', id: caseId } as const
    const resolved = await submitPanelForm(handle.db, w.staff, ref, 'resolve', {}, FIXTURE_NOW)
    expect(resolved).toMatchObject({ ok: true })
    expect(await loadCaseRow(handle.db, ref)).toMatchObject({ state: RENAMED })
    expect(
      await issueCitation(
        handle.db,
        store,
        w.staff,
        validInput(caseId, findingId, w.entryId),
        signal,
        CITATION_NOW,
      ),
    ).toEqual({ ok: false, error: 'case_closed' })
  })
})
