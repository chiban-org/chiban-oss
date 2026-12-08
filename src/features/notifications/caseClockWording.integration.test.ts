import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Db } from '@/db/client'
import { clocks, notificationOutbox } from '@/db/schema'
import { clocksOfApplication } from '@/features/clocks/clockOwner'
import { startClocksFor } from '@/features/clocks/startClocks'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { openCase } from '@/features/lifecycle/runner/openCase'
import { caseNumberOf } from '@/features/lifecycle/store/caseRow'
import { createMemoryTransport } from '@/features/mail/memoryTransport'
import { noticeOverdueClocks, warnClocksDueSoon } from '@/features/notifications/clockNotices'
import { queueCaseNotification } from '@/features/notifications/queue'
import { sendQueuedNotifications } from '@/features/notifications/send'
import { renderWording } from '@/features/notifications/wording/renderWording'
import { DEFAULT_WORDING } from '@/features/notifications/wording/wordingDefaults'
import { WORDING_KEY_INFO, WORDING_KEYS } from '@/features/notifications/wording/wordingKeys'
import { sampleValues } from '@/features/notifications/wording/wordingSamples'
import { setActivePackForTest } from '@/features/packs/registry'
import { makeApplication, setupPermitWorld } from '@/test/applicationFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { insertFixtureCase, lifecycleKindFixture, PROBE_CLOCK } from '@/test/lifecycleKindFixtures'
import { staffActor } from '@/test/parcels'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal
const at = (s: string) => new Date(`${s}T16:00:00Z`)
const EDITED_SUBJECT = 'Town edit: {{clock.name}} passed'
const EDITED_BODY = 'Edited by the town: {{application.number}} was due {{clock.due}}.'
const CASE_FIELDS = ['case.noun', 'case.number', 'clock.name', 'clock.due']

let handle: TestDb

beforeEach(async () => {
  handle = await makeTestDb()
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

async function publishTownEdit(db: Db): Promise<void> {
  await saveAndPublish(db, await staffActor(db, 'admin'), 'notification_wording', 'default', {
    key: 'default',
    events: { clock_overdue: { subject: EDITED_SUBJECT, body: EDITED_BODY } },
  })
}

async function overdue(db: Db, owner: CaseRef, ruleKey: string): Promise<void> {
  const [clock] = await db
    .select({ id: clocks.id })
    .from(clocks)
    .where(
      and(
        eq(clocks.caseKind, owner.kind),
        eq(clocks.caseId, owner.id),
        eq(clocks.ruleKey, ruleKey),
      ),
    )
  await db
    .update(clocks)
    .set({ status: 'overdue' })
    .where(eq(clocks.id, clock?.id ?? ''))
  await db.transaction((tx) => noticeOverdueClocks(tx, [clock?.id ?? ''], signal))
}

async function sentFor(db: Db, owner: CaseRef) {
  const queued = await db
    .select()
    .from(notificationOutbox)
    .where(
      and(eq(notificationOutbox.caseKind, owner.kind), eq(notificationOutbox.caseId, owner.id)),
    )
  const mail = createMemoryTransport()
  await sendQueuedNotifications(db, mail, signal, at('2027-01-20'))
  return { queued, mail: mail.sent }
}

async function openedCase(kind: CaseKind): Promise<CaseRef> {
  const ref = await insertFixtureCase(handle.db, lifecycleKindFixture(kind, { bound: true }), {
    bound: true,
  })
  const staff = await staffActor(handle.db, 'staff')
  await handle.db.transaction((tx) =>
    openCase(
      tx,
      staff,
      { case: ref, onDate: '2027-01-05' as CivilDate, expectedRowVersion: 1 },
      signal,
      at('2027-01-05'),
    ),
  )
  return ref
}

describe('clock notices worded for the kind of case', () => {
  it.each([
    ['records_request', 'Right-to-Know request'],
    ['enforcement_order', 'order'],
  ] as const)('names a %s by its noun and number', async (kind, noun) => {
    const ref = await openedCase(kind)
    const number = (await caseNumberOf(handle.db, ref)) ?? ''
    await publishTownEdit(handle.db)
    await overdue(handle.db, ref, PROBE_CLOCK)
    const { queued, mail } = await sentFor(handle.db, ref)
    expect(mail.length).toBeGreaterThan(0)
    expect(mail[0]?.text).toContain(
      `Probe clock for ${noun} ${number}: it was due January 15, 2027 and has passed.`,
    )
    expect(mail[0]?.text).not.toContain('application')
    expect(mail[0]?.subject).toBe(`Deadline passed: ${noun} ${number}, Probe clock`)
    expect(new Set(queued.map((r) => r.event))).toEqual(new Set(['case_clock_overdue']))
  })

  it('keeps the town edit of an application clock notice', async () => {
    const world = await setupPermitWorld(handle.db)
    await publishTownEdit(handle.db)
    const app = await makeApplication(handle.db, world, {
      state: 'under_review',
      responsibleUserId: world.staff.userId,
      facts: { classification: 'residential', dwellingUnits: 1, afterTheFact: false },
    })
    await handle.db.transaction((tx) =>
      startClocksFor(
        tx,
        app.applicationId,
        'application_completed',
        '2027-03-01' as CivilDate,
        signal,
      ),
    )
    const [clock] = await handle.db
      .select({ ruleKey: clocks.ruleKey })
      .from(clocks)
      .where(clocksOfApplication(app.applicationId))
    const owner: CaseRef = { kind: 'application', id: app.applicationId }
    await overdue(handle.db, owner, clock?.ruleKey ?? '')
    const { queued, mail } = await sentFor(handle.db, owner)
    expect(queued.map((r) => r.event)).toEqual(['clock_overdue'])
    expect(mail[0]?.text).toContain(`Edited by the town: ${app.number} was due`)
    expect(mail[0]?.subject).toMatch(/^Town edit: .+ passed$/)
  })
})

describe('due-soon notices on another kind of case', () => {
  const warnOn = (day: string) =>
    handle.db.transaction((tx) => warnClocksDueSoon(tx, day as CivilDate, signal))

  async function probeClockOf(ref: CaseRef) {
    const [clock] = await handle.db
      .select({ id: clocks.id, currentDue: clocks.currentDue })
      .from(clocks)
      .where(and(eq(clocks.caseId, ref.id), eq(clocks.ruleKey, PROBE_CLOCK)))
    return clock
  }

  it('warns each manager once with the case notice', async () => {
    const ref = await openedCase('records_request')
    await warnOn('2027-01-12')
    await warnOn('2027-01-13')
    const { queued, mail } = await sentFor(handle.db, ref)
    expect(queued.length).toBeGreaterThan(0)
    expect(queued.map((r) => r.event)).toEqual(queued.map(() => 'case_clock_due_soon'))
    expect(new Set(queued.map((r) => r.recipientUserId)).size).toBe(queued.length)
    expect(mail[0]?.text).toContain('Probe clock for Right-to-Know request')
  })

  it('does not warn again for a clock already warned under the application event', async () => {
    const ref = await openedCase('records_request')
    const clock = await probeClockOf(ref)
    const staff = await staffActor(handle.db, 'staff')
    await handle.db.transaction((tx) =>
      queueCaseNotification(
        tx,
        {
          event: 'clock_due_soon',
          owner: ref,
          recipientUserIds: [staff.userId],
          discriminator: `clock:${clock?.id ?? ''}:${clock?.currentDue ?? ''}`,
        },
        signal,
      ),
    )
    await warnOn('2027-01-12')
    const queued = await handle.db
      .select({ event: notificationOutbox.event })
      .from(notificationOutbox)
      .where(eq(notificationOutbox.caseId, ref.id))
    expect(queued.map((r) => r.event)).toEqual(['clock_due_soon'])
  })
})

describe('the wording settings for case clock notices', () => {
  it('list both keys for staff with the case fields', () => {
    expect(WORDING_KEYS).toEqual(
      expect.arrayContaining(['case_clock_due_soon', 'case_clock_overdue']),
    )
    expect(WORDING_KEY_INFO.case_clock_due_soon).toMatchObject({
      label: 'Case deadline coming up',
      audience: 'staff',
      fields: CASE_FIELDS,
      link: 'required',
    })
    expect(WORDING_KEY_INFO.case_clock_overdue).toMatchObject({
      label: 'Case deadline passed',
      audience: 'staff',
      fields: CASE_FIELDS,
      link: 'required',
    })
  })

  it('fill every field of the standard wording from the samples', () => {
    const samples = sampleValues('Town of Alder Pond')
    const filled = new Map(Object.entries(samples))
    const keys = [
      [WORDING_KEY_INFO.case_clock_due_soon, DEFAULT_WORDING.case_clock_due_soon],
      [WORDING_KEY_INFO.case_clock_overdue, DEFAULT_WORDING.case_clock_overdue],
    ] as const
    for (const [info, wording] of keys) {
      for (const field of info.fields) {
        expect(filled.get(field), `${info.label} ${field}`).toBeTruthy()
      }
      expect(renderWording(wording, samples, null).text, info.label).toContain(
        `${samples['clock.name']} for ${samples['case.noun']} ${samples['case.number']}: `,
      )
    }
    expect(DEFAULT_WORDING.case_clock_due_soon.body).toBe(
      '{{clock.name}} for {{case.noun}} {{case.number}}: due {{clock.due}}. Open the case to act before it passes.',
    )
  })
})
