import { sql } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { rtkRequests } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { PRE_FILING_STATE } from '@/features/lifecycle/caseRef'
import { emitCaseEvent } from '@/features/lifecycle/events/caseEvents'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { runMove } from '@/features/lifecycle/runner/runMove'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import type { Lifecycle } from '@/features/packs/schema'
import { loggedRequest } from '@/test/rtkFixtures'
import type { CivilDate } from '@/types/civilDate'

export const XX_PROMPTLY_KEY = 'xx.rtk.promptly'
export const XX_STATED_TIME_FIXTURE_KEY = 'xx.rtk.stated_time_fixture'
export const RTK_TIME_STATEMENT = 'rtk_time_statement'

const RECORDS_ACT_4 = {
  label: 'Vellmora Records Act 4',
  url: 'https://laws.example/vellmora/records-act',
}
const signal = new AbortController().signal
const at = (on: string) => new Date(`${on}T16:00:00Z`)

export const promptlyFixture: Lifecycle = {
  key: 'xx.records_promptly',
  version: 1,
  caseKind: 'records_request',
  initial: 'open',
  clockRules: [XX_PROMPTLY_KEY, XX_STATED_TIME_FIXTURE_KEY],
  states: [
    { key: 'open', label: 'Open', category: 'open' },
    { key: 'answered', label: 'Answered', category: 'closed_approved', terminal: true },
    { key: 'denied', label: 'Denied', category: 'closed_denied', terminal: true },
  ],
  transitions: [
    {
      key: 'respond',
      label: 'Respond',
      from: 'open',
      to: 'answered',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: 'state_time',
      label: 'State the time needed',
      from: 'open',
      action: { type: 'staff_action' },
      actors: ['official'],
    },
    {
      key: 'deemed_denied',
      label: 'Treated as denied',
      from: 'open',
      to: 'denied',
      action: { type: 'staff_action' },
      actors: ['operation_of_law'],
      citation: RECORDS_ACT_4,
      operationOfLaw: { clock: XX_PROMPTLY_KEY, trigger: 'on_record', effectiveOn: 'request_on' },
    },
  ],
}

export function boundRecordsLifecycle(key: string, clockRules: readonly string[]): Lifecycle {
  return {
    ...promptlyFixture,
    key,
    clockRules: [...clockRules],
    states: promptlyFixture.states.filter((st) => st.key !== 'denied'),
    transitions: promptlyFixture.transitions.filter((t) => t.operationOfLaw === undefined),
  }
}

export async function requestOn(
  db: Db,
  staff: Actor,
  lifecycle: Lifecycle,
  receivedOn: CivilDate,
): Promise<CaseRef> {
  const ref: CaseRef = { kind: 'records_request', id: await loggedRequest(db, staff) }
  await db.execute(
    sql`update ${rtkRequests} set state = ${PRE_FILING_STATE}, state_category = 'intake', lifecycle_key = ${lifecycle.key}, lifecycle_version = ${lifecycle.version}, row_version = 1 where id = ${ref.id}`,
  )
  await db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: receivedOn, expectedRowVersion: 1 },
      signal,
      at(receivedOn),
    ),
  )
  return ref
}

export async function promptlyRequest(
  db: Db,
  staff: Actor,
  receivedOn: CivilDate,
): Promise<CaseRef> {
  return await requestOn(db, staff, promptlyFixture, receivedOn)
}

export async function statedTime(
  db: Db,
  staff: Actor,
  ref: CaseRef,
  input: { on: CivilDate; statedDue: CivilDate },
): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await loadCaseRow(tx, ref)
    await runMove(
      tx,
      {
        case: ref,
        transitionKey: 'state_time',
        expectedRowVersion: row?.rowVersion ?? 0,
        payload: { acted_on: input.on },
        effectiveOn: input.on,
        decidedBy: { kind: 'person', userId: staff.userId },
        recordedBy: staff,
      },
      signal,
      at(input.on),
    )
    await emitCaseEvent(tx, ref, RTK_TIME_STATEMENT, input.on, signal, {
      payload: { stated_due: input.statedDue },
      now: at(input.on),
    })
  })
}
