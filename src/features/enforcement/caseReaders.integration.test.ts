import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { loadCaseDetail } from '@/features/enforcement/caseDetail'
import { loadCaseDueIndex } from '@/features/enforcement/caseDueIndex'
import { listCasePage } from '@/features/enforcement/caseList'
import { EVERY_CASE_ABILITY, nextStepText } from '@/features/enforcement/caseNextStep'
import { listCaseQueue } from '@/features/enforcement/caseQueue'
import { caseStageInput } from '@/features/enforcement/caseStageInput'
import { moveEnforcementCase } from '@/features/enforcement/cases'
import { caseStages } from '@/features/enforcement/stageStrip'
import { planCaseWork } from '@/features/enforcement/workPlan'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadEnforcementSection } from '@/features/staffHome/enforcementHome'
import { loadNavViewer } from '@/features/staffNav/viewer'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  at,
  caseRowOf,
  caseWithFinding,
  investigatingCase,
  openedCase,
} from '@/test/enforcementCaseFixtures'
import {
  type EnforcementWorld,
  issuedOrder,
  setupEnforcementWorld,
} from '@/test/enforcementFixtures'
import { makeTestStore } from '@/test/objectStore'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const TODAY = '2027-03-20' as CivilDate
let handle: TestDb
let world: EnforcementWorld
let officer: Actor

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupEnforcementWorld(handle.db)
  officer = world.staff
})
afterEach(async () => {
  await handle.drop()
})

async function readers(ref: CaseRef) {
  const page = await listCasePage(
    handle.db,
    officer,
    { filters: {}, limit: 50, offset: 0 },
    TODAY,
    signal,
  )
  const row = page.rows.find((r) => r.caseId === ref.id)
  const queue = await listCaseQueue(
    handle.db,
    officer,
    { filters: {}, limit: 50, offset: 0 },
    TODAY,
    signal,
  )
  const queued = queue.rows.find((r) => r.caseId === ref.id)
  const detail = await loadCaseDetail(handle.db, officer, ref.id, TODAY, signal)
  if (!detail.ok) throw new Error('no detail')
  const plan = planCaseWork(detail.value, { abilities: EVERY_CASE_ABILITY, responsible: null })
  const stages = caseStages(caseStageInput(detail.value, plan)).map((s) => `${s.key}:${s.status}`)
  const index = await loadCaseDueIndex(handle.db, officer, TODAY, signal)
  const viewer = await loadNavViewer(handle.db, officer, signal)
  const home = await loadEnforcementSection({
    db: handle.db,
    actor: officer,
    viewer,
    today: TODAY,
    now: at(TODAY),
    signal,
  })
  return {
    chip: [row?.statusLabel, row?.statusChip],
    queue: queued?.nextStep == null ? 'none' : nextStepText(queued.nextStep),
    stages,
    indexed: index.inputs.has(ref.id),
    home: home?.rows.map((r) => `${r.label}: ${r.count}`),
  }
}

describe('enforcement case readers', () => {
  it('reads a case at intake', async () => {
    const ref = await openedCase(handle.db, officer, '2027-03-01')
    expect(await readers(ref)).toMatchInlineSnapshot(`
      {
        "chip": [
          "Received",
          "neutral",
        ],
        "home": [
          "Open cases past a deadline: 0",
          "Open cases assigned to you: 1",
          "Open cases with no one assigned: 0",
        ],
        "indexed": false,
        "queue": "Town: start the investigation",
        "stages": [
          "intake:current",
          "investigating:upcoming",
          "violation_found:upcoming",
          "order_issued:upcoming",
          "in_court:upcoming",
          "resolved:upcoming",
          "closed:upcoming",
        ],
      }
    `)
  })

  it('reads a case under investigation', async () => {
    const ref = await investigatingCase(handle.db, officer, '2027-03-01')
    expect(await readers(ref)).toMatchInlineSnapshot(`
      {
        "chip": [
          "Under investigation",
          "neutral",
        ],
        "home": [
          "Open cases past a deadline: 0",
          "Open cases assigned to you: 1",
          "Open cases with no one assigned: 0",
        ],
        "indexed": false,
        "queue": "Town: record a finding",
        "stages": [
          "intake:done",
          "investigating:current",
          "violation_found:upcoming",
          "order_issued:upcoming",
          "in_court:upcoming",
          "resolved:upcoming",
          "closed:upcoming",
        ],
      }
    `)
  })

  it('reads a case with a violation found', async () => {
    const { ref } = await caseWithFinding(handle.db, officer, '2027-03-01')
    expect(await readers(ref)).toMatchInlineSnapshot(`
      {
        "chip": [
          "Violation found",
          "failed",
        ],
        "home": [
          "Open cases past a deadline: 0",
          "Open cases assigned to you: 1",
          "Open cases with no one assigned: 0",
        ],
        "indexed": false,
        "queue": "Town: send a notice of violation",
        "stages": [
          "intake:done",
          "investigating:done",
          "violation_found:current",
          "order_issued:upcoming",
          "in_court:upcoming",
          "resolved:upcoming",
          "closed:upcoming",
        ],
      }
    `)
  })

  it('reads a case with an order issued, then resolved', async () => {
    const { store } = await makeTestStore()
    const order = await issuedOrder(handle.db, store, world)
    const ref: CaseRef = { kind: 'enforcement_case', id: order.caseId }
    expect(await readers(ref)).toMatchInlineSnapshot(`
      {
        "chip": [
          "Order issued",
          "overdue",
        ],
        "home": [
          "Open cases past a deadline: 0",
          "Open cases assigned to you: 1",
          "Open cases with no one assigned: 0",
        ],
        "indexed": true,
        "queue": "Town: record the check for the owner of record",
        "stages": [
          "intake:done",
          "investigating:done",
          "violation_found:done",
          "order_issued:current",
          "in_court:upcoming",
          "resolved:upcoming",
          "closed:upcoming",
        ],
      }
    `)
    const { rowVersion } = await caseRowOf(handle.db, ref)
    const resolved = await moveEnforcementCase(
      handle.db,
      officer,
      { caseId: ref.id, purpose: 'resolve', expectedRowVersion: rowVersion },
      signal,
      at(TODAY),
    )
    expect(resolved).toMatchObject({ ok: true })
    expect(await readers(ref)).toMatchInlineSnapshot(`
      {
        "chip": [
          "Resolved",
          "passed",
        ],
        "home": [
          "Open cases past a deadline: 0",
          "Open cases assigned to you: 0",
          "Open cases with no one assigned: 0",
        ],
        "indexed": false,
        "queue": "Town: close the case",
        "stages": [
          "intake:done",
          "investigating:done",
          "violation_found:done",
          "order_issued:done",
          "resolved:current",
          "closed:upcoming",
        ],
      }
    `)
  })
})
