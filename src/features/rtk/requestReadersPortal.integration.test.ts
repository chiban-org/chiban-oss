import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { setActivePackForTest } from '@/features/packs/registry'
import { loadPortalRecordsRequests } from '@/features/portal/recordsRequests'
import {
  makeReadersWorld,
  READERS_TODAY,
  type ReadersWorld,
  sixRequests,
} from '@/features/rtk/requestReadersWorld'
import { requestMatches } from '@/features/search/recordMatchesRecords'
import type { TestDb } from '@/test/db'

const signal = new AbortController().signal
const TODAY = READERS_TODAY
let w: ReadersWorld
let handle: TestDb
let requester: Actor

beforeEach(async () => {
  w = await makeReadersWorld()
  ;({ handle, requester } = w)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('records requests in the portal and in search', () => {
  it('shows the requests in the portal and in search', async () => {
    await sixRequests(w)
    expect(
      (await loadPortalRecordsRequests(handle.db, requester, signal)).map((r) => [
        r.receivedOn,
        r.status,
        r.due === null ? null : `${r.due.label} ${r.due.on}`,
        r.endedOn,
      ]),
    ).toMatchInlineSnapshot(`
      [
        [
          "2026-11-09",
          "Acknowledged",
          null,
          null,
        ],
        [
          "2026-11-07",
          "Responded",
          null,
          null,
        ],
        [
          "2026-11-03",
          "Withdrawn by the requester",
          null,
          "2026-11-05",
        ],
        [
          "2026-11-02",
          "Closed",
          null,
          "2026-11-04",
        ],
        [
          "2026-11-02",
          "Waiting for the town's estimated date",
          "Response due 2026-11-30",
          null,
        ],
        [
          "2026-10-30",
          "Open",
          "Acknowledgement due 2026-11-09",
          null,
        ],
      ]
    `)
    const found = await requestMatches(handle.db, 'o', TODAY)
    expect(found.rows.map((r) => [r.detail, r.chip?.label, r.chip?.status])).toMatchInlineSnapshot(`
      [
        [
          "Rowan Ashby, Snow plow contracts",
          "Acknowledged",
          "neutral",
        ],
        [
          "Rowan Ashby, Cemetery lot deeds",
          "Responded",
          "passed",
        ],
        [
          "Rowan Ashby, Survey notes",
          "Withdrawn by the requester",
          "neutral",
        ],
        [
          "Rowan Ashby, Old petition",
          "Closed",
          "neutral",
        ],
        [
          "Rowan Ashby, Road crew work orders",
          "Waiting for the town's estimated date",
          "neutral",
        ],
      ]
    `)
  })
})
