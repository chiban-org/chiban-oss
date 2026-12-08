import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { listRtkRequestPage, rtkRequestFacets } from '@/features/rtk/requestList'
import { requestChipGroups } from '@/features/rtk/requestListChips'
import { readRequestsView } from '@/features/rtk/requestListParams'
import {
  makeReadersWorld,
  READERS_TODAY,
  type ReadersWorld,
  sixRequests,
} from '@/features/rtk/requestReadersWorld'
import { requestRowChipStatus, requestStatusLabel } from '@/features/rtk/requestStatus'
import { rtkRequestView } from '@/features/rtk/requests'
import { requestStages } from '@/features/rtk/stageStrip'
import { planRequestWork } from '@/features/rtk/workPlan'
import type { TestDb } from '@/test/db'

const signal = new AbortController().signal
const TODAY = READERS_TODAY
let w: ReadersWorld
let handle: TestDb
let custodian: Actor

beforeEach(async () => {
  w = await makeReadersWorld()
  ;({ handle, custodian } = w)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function listShown() {
  const page = await listRtkRequestPage(
    handle.db,
    custodian,
    { filters: {}, limit: 50, offset: 0, today: TODAY },
    signal,
  )
  const byDue = (a: { dueOn: string | null; description: string }, b: typeof a) =>
    (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') ||
    a.description.localeCompare(b.description)
  return [...page.rows]
    .sort(byDue)
    .map((row) => [
      row.description,
      requestStatusLabel(row),
      requestRowChipStatus(
        row.status,
        row.dueOn !== null && row.dueOn < TODAY,
        row.firstResponseKind,
      ),
      row.dueOn,
    ])
}

async function viewsShown() {
  const page = await listRtkRequestPage(
    handle.db,
    custodian,
    { filters: {}, limit: 50, offset: 0, today: TODAY },
    signal,
  )
  const shown = []
  const rows = [...page.rows].sort((a, b) => a.description.localeCompare(b.description))
  for (const row of rows) {
    const view = await rtkRequestView(handle.db, custodian, row.id, TODAY, signal)
    if (!view.ok) throw new Error(view.error)
    const plan = planRequestWork({
      request: { ...view.value, withholdings: view.value.withholdings.length },
      approvals: [],
    })
    shown.push({
      asked: row.description,
      stages: requestStages(view.value).map((s) => `${s.label}:${s.status}`),
      sentence: plan.sentence,
      now: plan.now?.task ?? null,
      groups: plan.groups.map((g) => g.key),
    })
  }
  return shown
}

describe('records request readers on the NH pack with acknowledgements', () => {
  it('lists, labels and chips the requests', async () => {
    await sixRequests(w)
    expect(await listShown()).toMatchInlineSnapshot(`
      [
        [
          "Minutes of the drainage meetings",
          "Open",
          "overdue",
          "2026-11-09",
        ],
        [
          "Road crew work orders",
          "Waiting for the town's estimated date",
          "neutral",
          "2026-11-30",
        ],
        [
          "Cemetery lot deeds",
          "Responded",
          "passed",
          null,
        ],
        [
          "Old petition",
          "Closed",
          "neutral",
          null,
        ],
        [
          "Snow plow contracts",
          "Acknowledged",
          "neutral",
          null,
        ],
        [
          "Survey notes",
          "Withdrawn by the requester",
          "neutral",
          null,
        ],
      ]
    `)
    const facets = await rtkRequestFacets(
      handle.db,
      custodian,
      { filters: {}, today: TODAY },
      signal,
    )
    expect(
      requestChipGroups(readRequestsView({}).params, facets).map((group) => [
        group.label,
        ...group.chips.map((chip) => `${chip.label}:${chip.count ?? ''}`),
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "Status",
          "Open:1",
          "Acknowledged:1",
          "Responded:1",
          "Waiting for the town's estimated date:1",
          "Closed:1",
          "Withdrawn by the requester:1",
        ],
        [
          "Deadline",
          "Overdue:1",
          "Due this week:0",
          "No deadline running:4",
        ],
      ]
    `)
  })

  it('shows each request stage strip and work plan', async () => {
    await sixRequests(w)
    expect(await viewsShown()).toMatchInlineSnapshot(`
      [
        {
          "asked": "Cemetery lot deeds",
          "groups": [
            "first_response",
            "release",
          ],
          "now": "Close the request",
          "sentence": "Waiting on: Town. Close the request.",
          "stages": [
            "Received:done",
            "Responded:current",
            "Closed:upcoming",
          ],
        },
        {
          "asked": "Minutes of the drainage meetings",
          "groups": [
            "first_response",
            "denial",
            "release",
          ],
          "now": "Send the first response",
          "sentence": "Waiting on: Town. Send the first response now. First response due November 9, 2026, 3 days overdue.",
          "stages": [
            "Received:current",
            "Responded:upcoming",
            "Closed:upcoming",
          ],
        },
        {
          "asked": "Old petition",
          "groups": [
            "first_response",
          ],
          "now": null,
          "sentence": "This request is closed.",
          "stages": [
            "Received:done",
            "Closed:done",
          ],
        },
        {
          "asked": "Road crew work orders",
          "groups": [
            "first_response",
            "denial",
            "release",
          ],
          "now": "Release the records",
          "sentence": "Waiting on: Town. Release the records or deny the request. Date the town stated: November 30, 2026, 18 days left.",
          "stages": [
            "Received:done",
            "Time stated:current",
            "Responded:upcoming",
            "Closed:upcoming",
          ],
        },
        {
          "asked": "Snow plow contracts",
          "groups": [
            "first_response",
            "release",
          ],
          "now": "Send the time estimate or the records",
          "sentence": "Waiting on: Town. Send the time estimate or the records.",
          "stages": [
            "Received:done",
            "Acknowledged:current",
            "Responded:upcoming",
            "Closed:upcoming",
          ],
        },
        {
          "asked": "Survey notes",
          "groups": [
            "first_response",
          ],
          "now": null,
          "sentence": "The requester withdrew this request.",
          "stages": [
            "Received:done",
            "Withdrawn:current",
          ],
        },
      ]
    `)
  })
})
