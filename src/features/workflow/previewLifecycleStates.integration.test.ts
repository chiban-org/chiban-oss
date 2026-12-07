import { KY_PACK } from '@packs/ky'
import { KY_MAP_AMENDMENT_STARTER } from '@packs/ky/starters/mapAmendment'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { saveDraft } from '@/features/config/store'
import { setActivePackForTest } from '@/features/packs/registry'
import { previewWorkflow, type WorkflowPreview } from '@/features/workflow/previewWorkflow'
import { type PermitWorld, setupPermitWorld } from '@/test/applicationFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const d = (s: string) => s as CivilDate
let handle: TestDb
let world: PermitWorld

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupPermitWorld(handle.db)
  setActivePackForTest(KY_PACK)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function mapAmendmentPreview(): Promise<WorkflowPreview> {
  const body = KY_MAP_AMENDMENT_STARTER.applicationType
  const saved = await saveDraft(
    handle.db,
    world.admin,
    { kind: 'application_type', key: body.key, body },
    signal,
  )
  if (!saved.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'draft failed')
  const result = await previewWorkflow(
    handle.db,
    world.admin,
    {
      versionId: saved.value.versionId,
      sampleDates: {
        received: d('2027-03-24'),
        accepted: d('2027-03-26'),
        meeting: d('2027-04-14'),
      },
    },
    signal,
  )
  if (!result.ok) throw new AppError(ErrorIds.DB_INVARIANT, `preview: ${result.error}`)
  return result.value
}

describe('previewing a Kentucky map amendment', () => {
  it('walks the states its own lifecycle can enter, with every configured substep', async () => {
    const preview = await mapAmendmentPreview()
    expect(preview.steps.map((s) => [s.state, s.substeps.map((sub) => sub.label)])).toEqual([
      ['draft', []],
      ['filed', []],
      ['commission_review', ['Hearing']],
      ['tied', ['Tie vote']],
      ['awaiting_legislative_body', ['Recommended']],
      ['with_legislative_body', ['With the legislative body']],
      ['adopted', ['Adopted']],
      ['final_by_law', []],
      ['closed', []],
    ])
  })

  it('shows each clock once', async () => {
    const keys = (await mapAmendmentPreview()).steps.flatMap((s) => s.clocks.map((c) => c.ruleKey))
    expect(keys.length).toBeGreaterThan(0)
    expect(keys).toEqual([...new Set(keys)])
  })
})
