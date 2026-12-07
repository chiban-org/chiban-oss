import { eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { noticeItems, noticeSets } from '@/db/schema'
import { drawnForCurrentParcels } from '@/features/abutters/listCurrency'
import { currentIssuedList } from '@/features/abutters/queries'
import { loadApplicationContext } from '@/features/applications/context'
import type { BoardSettingsBody } from '@/features/boards/boardSettingsSchema'
import { boardForKind } from '@/features/boards/townBoards'
import type { TownCalendar } from '@/features/clocks/townCalendar'
import { getPublished } from '@/features/config/store'
import {
  conditionalRecipientDeterminations,
  type DeterminationFlags,
  neededDeterminations,
  requiredFlags,
} from '@/features/determinations/flags'
import { optionSnapshotOf } from '@/features/localOptions/snapshot'
import {
  type ItemRow,
  type PublicNotice,
  publicName,
  rowFor,
  townExtras,
} from '@/features/notices/deriveItemRows'
import { noticePlaceRecorded, requiresPropertyLocation } from '@/features/notices/propertyLocation'
import { rolesMissingFromList } from '@/features/notices/requiredRecipients'
import {
  type PlanInput,
  type PlannedRequirement,
  planRequirement,
} from '@/features/notices/requirementPlan'
import {
  enabledUnder,
  noticeRequirementRules,
  requirementsFor,
} from '@/features/notices/requirementsFor'
import { signSiteAddress } from '@/features/notices/signRecipient'
import { townLeads } from '@/features/notices/townLeads'
import { loadTownCalendar } from '@/features/officeClosures/loadTownCalendar'
import { loadPack } from '@/features/packs/loadPack'
import type {
  LocalOptionValues,
  NoticeRequirementRule,
  ProceedingClassification,
} from '@/features/packs/schema'
import { type CivilDate, compareCivil } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export interface DeriveInput {
  subjectKind: string
  subjectId: string
  applicationId: string
  anchorDate: CivilDate
  stage: NoticeRequirementRule['stage']
}

export type DeriveError =
  | 'no_issued_list'
  | 'determination_missing'
  | 'list_out_of_date'
  | 'list_missing_required_recipient'
  | 'not_found'
  | 'property_location_missing'

function publicChoices(notice: PublicNotice | null): PlanInput['publicChoice'][] {
  if (notice === null) return [null]
  const chosen: PlanInput['publicChoice'][] = []
  if (notice.posting) chosen.push('public_posting')
  if (notice.publication && notice.newspaper !== null) chosen.push('newspaper')
  return chosen.length === 0 ? [null] : chosen
}

interface Context {
  classification: ProceedingClassification
  recipients: NonNullable<Awaited<ReturnType<typeof currentIssuedList>>>['snapshot']['recipients']
  flags: DeterminationFlags
  options: LocalOptionValues
  notice: PublicNotice | null
  leads: Record<string, number>
  calendar: TownCalendar
  all: NoticeRequirementRule[]
  signAddress: string | null
}

export function mailsToNoOne(classification: ProceedingClassification): boolean {
  return (
    classification.hearingNoticeWithoutAbutters === true &&
    classification.abutters === null &&
    noticeRequirementRules(classification).every((rule) => !('roles' in rule.recipients))
  )
}

async function issuedRecipients(
  tx: Tx,
  applicationId: string,
  classification: ProceedingClassification,
  signal: AbortSignal,
): Promise<Result<Context['recipients'], DeriveError>> {
  const list = await currentIssuedList(tx, applicationId, signal)
  if (list === null) return mailsToNoOne(classification) ? ok([]) : err('no_issued_list')
  if (!(await drawnForCurrentParcels(tx, list, signal))) return err('list_out_of_date')
  return ok(list.snapshot.recipients)
}

async function loadContext(
  tx: Tx,
  applicationId: string,
  stage: NoticeRequirementRule['stage'],
  signal: AbortSignal,
): Promise<Result<Context, DeriveError>> {
  const app = await loadApplicationContext(tx, applicationId, signal)
  if (app === null) return err('not_found')
  const pack = loadPack()
  const classification = pack.classifications.find((c) => c.key === app.typeBody.classification)
  if (classification === undefined) return err('not_found')
  const recipients = await issuedRecipients(tx, applicationId, classification, signal)
  if (!recipients.ok) return recipients
  const all = noticeRequirementRules(classification)
  const options = optionSnapshotOf(app)
  const enabled = enabledUnder(all, options)
  const needed = [
    ...neededDeterminations(enabled, stage),
    ...conditionalRecipientDeterminations(classification, enabled, stage),
  ]
  const flags = await requiredFlags(tx, applicationId, needed)
  if (flags === null) return err('determination_missing')
  const settings = await getPublished(tx, 'board_settings', 'default', signal)
  const entries = (settings?.body as BoardSettingsBody | undefined)?.boards ?? []
  const board =
    classification.boardKind === null
      ? null
      : await boardForKind(tx, classification.boardKind, signal)
  const notice = entries.find((b) => b.boardId === board?.id)?.publicNotice ?? null
  const leads = await townLeads(tx, all, signal)
  const calendar = await loadTownCalendar(tx, signal)
  const signAddress = all.some((r) => r.channel === 'on_property_sign')
    ? await signSiteAddress(tx, applicationId, signal)
    : null
  return ok({
    classification,
    recipients: recipients.value,
    flags,
    options,
    notice,
    leads,
    calendar,
    all,
    signAddress,
  })
}

function rowsForRequirement(
  rule: NoticeRequirementRule,
  ctx: Context,
  input: DeriveInput,
  setId: string,
): { rows: ItemRow[]; publicPlan: PlannedRequirement | null } {
  const rows: ItemRow[] = []
  let publicPlan: PlannedRequirement | null = null
  const choices = typeof rule.channel === 'string' ? [null] : publicChoices(ctx.notice)
  for (const publicChoice of choices) {
    const plan = planRequirement(rule, {
      hearingDate: input.anchorDate,
      calendar: ctx.calendar,
      flags: ctx.flags,
      townLeadDays: ctx.leads,
      publicChoice,
      stage: input.stage,
      options: ctx.options,
    })
    if (plan === null) continue
    if ('public' in rule.recipients) {
      if (plan.channel !== 'on_property_sign') publicPlan = plan
      rows.push(
        rowFor(rule, plan, setId, {
          recipientKey: null,
          recipientName: publicName(plan.channel, ctx.notice, ctx.signAddress),
          recipientAddress: null,
          roles: [],
        }),
      )
      continue
    }
    const wanted = new Set<string>(rule.recipients.roles)
    for (const r of ctx.recipients.filter((x) => x.roles.some((o) => wanted.has(o)))) {
      rows.push(
        rowFor(rule, plan, setId, {
          recipientKey: r.key,
          recipientName: r.name,
          recipientAddress: r.mailingAddress,
          roles: r.roles,
        }),
      )
    }
  }
  return { rows, publicPlan }
}

function switchedOffByOptions(ctx: Context, applicable: number, stage: DeriveInput['stage']) {
  if (applicable > 0) return false
  const staged = ctx.all.filter((rule) => rule.stage === stage)
  return enabledUnder(staged, ctx.options).length < staged.length
}

function earlierPlan(
  current: PlannedRequirement | null,
  next: PlannedRequirement | null,
): PlannedRequirement | null {
  if (current === null) return next
  if (next === null) return current
  return compareCivil(next.dueOn, current.dueOn) < 0 ? next : current
}

export async function deriveNoticeItems(
  tx: Tx,
  input: DeriveInput,
  signal: AbortSignal,
): Promise<Result<{ setId: string; items: number }, DeriveError>> {
  signal.throwIfAborted()
  const loaded = await loadContext(tx, input.applicationId, input.stage, signal)
  if (!loaded.ok) return loaded
  const ctx = loaded.value
  const rows: ItemRow[] = []
  let publicPlan: PlannedRequirement | null = null
  const applicable = requirementsFor(ctx.classification, ctx.flags, input.stage, ctx.options)
  const listed = ctx.recipients
  if (rolesMissingFromList(ctx.classification, applicable, ctx.flags, listed).length > 0) {
    return err('list_missing_required_recipient')
  }
  if (
    requiresPropertyLocation(applicable) &&
    !(await noticePlaceRecorded(tx, input.applicationId))
  ) {
    return err('property_location_missing')
  }
  for (const rule of applicable) {
    const made = rowsForRequirement(rule, ctx, input, '')
    if (rule.onlyWhen !== undefined && 'roles' in rule.recipients && made.rows.length === 0) {
      return err('list_out_of_date')
    }
    rows.push(...made.rows)
    publicPlan = earlierPlan(publicPlan, made.publicPlan)
  }
  const [set] = await tx
    .insert(noticeSets)
    .values({
      subjectKind: input.subjectKind,
      subjectId: input.subjectId,
      applicationId: input.applicationId,
      ownerCaseKind: 'application',
      ownerCaseId: input.applicationId,
      anchorDate: input.anchorDate,
      noApplicableRequirements: switchedOffByOptions(ctx, applicable.length, input.stage),
    })
    .returning({ id: noticeSets.id })
  const setId = set?.id ?? ''
  if (publicPlan !== null && ctx.notice !== null)
    rows.push(...townExtras('', publicPlan, ctx.notice))
  const stamped = rows.map((r) => ({ ...r, setId }))
  if (stamped.length > 0) await tx.insert(noticeItems).values(stamped)
  return ok({ setId, items: stamped.length })
}
