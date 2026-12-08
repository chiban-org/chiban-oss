import { and, eq, gte, inArray, isNotNull, lte, ne, notInArray, type SQL, sql } from 'drizzle-orm'
import type { Capability } from '@/constants/capabilities'
import type { Tx } from '@/db/client'
import {
  applications,
  clocks,
  type NotificationEvent,
  notificationOutbox,
  roleCapabilities,
  userRoles,
  users,
} from '@/db/schema'
import { FULL_RECORD_ROLES } from '@/features/access/roles'
import { loadActor } from '@/features/auth/actor'
import { requireDue } from '@/features/clocks/clockDue'
import type { CaseKind, CaseRef } from '@/features/lifecycle/caseRef'
import { loadCaseRow } from '@/features/lifecycle/store/caseRow'
import { MANAGER_CAPABILITY, managesCase } from '@/features/notifications/caseManagers'
import { queueCaseNotification } from '@/features/notifications/queue'
import { loadPack, ruleByKey } from '@/features/packs/loadPack'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import { WARNING_DAYS } from '@/features/queue/workQueue'
import { addDays, type CivilDate } from '@/types/civilDate'

export type ClockNoticeEvent = 'clock_due_soon' | 'clock_overdue'

export interface NoticeClock {
  id: string
  owner: CaseRef
  ruleKey: string
  ruleVersion: number
  currentDue: string
}

export function isActionDue(clock: Pick<NoticeClock, 'ruleKey' | 'ruleVersion'>): boolean {
  const rule = ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion)
  return rule.kind === 'clock' && rule.clockType === 'action_due'
}

function clockLabel(clock: NoticeClock): string {
  return ruleByKey(loadPack(), clock.ruleKey, clock.ruleVersion).label
}

function noticeEventFor(event: ClockNoticeEvent, owner: CaseRef): NotificationEvent {
  if (owner.kind === 'application') return event
  return event === 'clock_due_soon' ? 'case_clock_due_soon' : 'case_clock_overdue'
}

function discriminatorOf(clock: NoticeClock): string {
  return `clock:${clock.id}:${clock.currentDue}`
}

async function alreadyQueued(tx: Tx, event: ClockNoticeEvent, clock: NoticeClock) {
  const [found] = await tx
    .select({ id: notificationOutbox.id })
    .from(notificationOutbox)
    .where(
      and(
        inArray(notificationOutbox.event, [event, noticeEventFor(event, clock.owner)]),
        eq(notificationOutbox.caseKind, clock.owner.kind),
        eq(notificationOutbox.caseId, clock.owner.id),
        sql`${notificationOutbox.payload}->>'discriminator' = ${discriminatorOf(clock)}`,
      ),
    )
    .limit(1)
  return found !== undefined
}

async function managersOf(tx: Tx, capability: Capability): Promise<string[]> {
  const rows = await tx
    .selectDistinct({ id: users.id })
    .from(users)
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .innerJoin(roleCapabilities, eq(roleCapabilities.role, userRoles.role))
    .where(and(eq(users.isActive, true), eq(roleCapabilities.capability, capability)))
  return rows.map((r) => r.id)
}

async function responsibleStaff(tx: Tx, applicationId: string): Promise<string | null> {
  const [staff] = await tx
    .select({ id: users.id })
    .from(applications)
    .innerJoin(users, eq(users.id, applications.responsibleUserId))
    .innerJoin(userRoles, eq(userRoles.userId, users.id))
    .where(
      and(
        eq(applications.id, applicationId),
        eq(users.isActive, true),
        inArray(userRoles.role, [...FULL_RECORD_ROLES]),
      ),
    )
    .limit(1)
  return staff?.id ?? null
}

async function seeingCase(
  tx: Tx,
  userIds: readonly string[],
  owner: CaseRef,
  signal: AbortSignal,
): Promise<string[]> {
  const seeing: string[] = []
  for (const userId of userIds) {
    const actor = await loadActor(tx, userId, signal)
    if (actor !== null && (await managesCase(tx, actor, owner, signal))) seeing.push(userId)
  }
  return seeing
}

function staffResolver(tx: Tx, signal: AbortSignal): (owner: CaseRef) => Promise<string[]> {
  const managers = new Map<Capability, Promise<string[]>>()
  return async (owner) => {
    if (owner.kind === 'application') {
      const staff = await responsibleStaff(tx, owner.id)
      if (staff !== null) return [staff]
    }
    const capability = MANAGER_CAPABILITY[owner.kind]
    const found = managers.get(capability) ?? managersOf(tx, capability)
    managers.set(capability, found)
    if (owner.kind === 'application') return await found
    return await seeingCase(tx, await found, owner, signal)
  }
}

async function queueClockNotices(
  tx: Tx,
  input: { event: ClockNoticeEvent; clocks: readonly NoticeClock[] },
  signal: AbortSignal,
): Promise<void> {
  const staffFor = staffResolver(tx, signal)
  for (const clock of input.clocks) {
    if (await alreadyQueued(tx, input.event, clock)) continue
    await queueCaseNotification(
      tx,
      {
        event: noticeEventFor(input.event, clock.owner),
        owner: clock.owner,
        recipientUserIds: await staffFor(clock.owner),
        discriminator: discriminatorOf(clock),
        extra: { clockLabel: clockLabel(clock), dueOn: clock.currentDue },
      },
      signal,
    )
  }
}

const FINISHED_CATEGORIES: readonly StateCategory[] = ['closed_approved', 'closed_other']

const OPEN_APPLICATION = notInArray(applications.stateCategory, [...FINISHED_CATEGORIES])

const NOTICE_COLUMNS = {
  id: clocks.id,
  caseKind: clocks.caseKind,
  caseId: clocks.caseId,
  ruleKey: clocks.ruleKey,
  ruleVersion: clocks.ruleVersion,
  currentDue: clocks.currentDue,
}

interface NoticeRow {
  id: string
  caseKind: CaseKind
  caseId: string
  ruleKey: string
  ruleVersion: number
  currentDue: string | null
}

function noticeClockOf(row: NoticeRow): NoticeClock {
  return {
    id: row.id,
    owner: { kind: row.caseKind, id: row.caseId },
    ruleKey: row.ruleKey,
    ruleVersion: row.ruleVersion,
    currentDue: requireDue(row),
  }
}

async function caseStillOpen(tx: Tx, owner: CaseRef): Promise<boolean> {
  const row = await loadCaseRow(tx, owner)
  return row !== null && !FINISHED_CATEGORIES.includes(row.stateCategory)
}

async function noticeClocks(tx: Tx, condition: SQL | undefined): Promise<NoticeClock[]> {
  const where = and(condition, isNotNull(clocks.currentDue))
  const ofApplications = await tx
    .select(NOTICE_COLUMNS)
    .from(clocks)
    .innerJoin(
      applications,
      and(eq(clocks.caseKind, 'application'), eq(applications.id, clocks.caseId)),
    )
    .where(and(where, OPEN_APPLICATION))
  const ofOtherKinds = await tx
    .select(NOTICE_COLUMNS)
    .from(clocks)
    .where(and(where, ne(clocks.caseKind, 'application')))
  const others: NoticeClock[] = []
  for (const row of ofOtherKinds) {
    const clock = noticeClockOf(row)
    if (await caseStillOpen(tx, clock.owner)) others.push(clock)
  }
  return [...ofApplications.map(noticeClockOf), ...others]
}

export async function warnClocksDueSoon(
  tx: Tx,
  today: CivilDate,
  signal: AbortSignal,
): Promise<void> {
  const soon = await noticeClocks(
    tx,
    and(
      eq(clocks.status, 'running'),
      gte(clocks.currentDue, today),
      lte(clocks.currentDue, addDays(today, WARNING_DAYS)),
    ),
  )
  await queueClockNotices(tx, { event: 'clock_due_soon', clocks: soon.filter(isActionDue) }, signal)
}

export async function noticeOverdueClocks(
  tx: Tx,
  clockIds: readonly string[],
  signal: AbortSignal,
): Promise<void> {
  if (clockIds.length === 0) return
  const overdue = await noticeClocks(
    tx,
    and(inArray(clocks.id, [...clockIds]), eq(clocks.status, 'overdue')),
  )
  await queueClockNotices(tx, { event: 'clock_overdue', clocks: overdue }, signal)
}
