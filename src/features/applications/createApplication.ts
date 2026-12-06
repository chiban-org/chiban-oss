import { eq, sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { DbOrTx, Tx } from '@/db/client'
import { applicationNumberCounters, applicationParcels, applications, projects } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { pinCurrent } from '@/features/config/bindings'
import { checkApplicationType } from '@/features/config/publishChecks'
import { getVersion } from '@/features/config/store'
import { activeHoldFor } from '@/features/enforcement/holdReads'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import { getLocalOptions, intakeOpenNow } from '@/features/localOptions/settings'
import { loadPack } from '@/features/packs/loadPack'
import { linkRecordToParcel } from '@/features/parcels/recordLinks'
import { hasFullRecordAccess, isActiveParty } from '@/features/projects/access'
import { getTownSettings } from '@/features/town/settings'
import { civilYear, todayInTimeZone } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

const FALLBACK_TIME_ZONE = 'UTC'
const SEQUENCE_WIDTH = 4

export async function nextNumber(tx: Tx, prefix: string, year: number): Promise<string> {
  const [row] = await tx
    .insert(applicationNumberCounters)
    .values({ prefix, year, last: 1 })
    .onConflictDoUpdate({
      target: [applicationNumberCounters.prefix, applicationNumberCounters.year],
      set: { last: sql`${applicationNumberCounters.last} + 1` },
    })
    .returning({ last: applicationNumberCounters.last })
  return `${prefix}-${year}-${String(row?.last ?? 1).padStart(SEQUENCE_WIDTH, '0')}`
}

function isBoardType(typeBody: ApplicationTypeBody): boolean {
  const kind = loadPack().classifications.find((c) => c.key === typeBody.classification)?.boardKind
  return kind !== undefined && kind !== null
}

export async function createApplication(
  db: DbOrTx,
  actor: Actor,
  input: { projectId: string; applicationTypeKey: string; bypassHold?: true },
  signal: AbortSignal,
  now: Date = new Date(),
): Promise<
  Result<
    { applicationId: string; number: string },
    'forbidden' | 'not_published' | 'config_inconsistent' | 'parcel_held'
  >
> {
  signal.throwIfAborted()
  const permitted =
    hasFullRecordAccess(actor) || (await isActiveParty(db, actor.userId, input.projectId))
  if (!permitted) return err('forbidden')
  const town = await getTownSettings(db, signal)
  const timeZone = town.ok ? town.value.timeZone : FALLBACK_TIME_ZONE
  const year = civilYear(todayInTimeZone(timeZone, now))
  return await transactionResult(db, async (tx) => {
    const [project] = await tx.select().from(projects).where(eq(projects.id, input.projectId))
    if (project === undefined) return err('forbidden')
    if (input.bypassHold !== true && (await activeHoldFor(tx, project.parcelId, signal)) !== null) {
      return err('parcel_held')
    }
    const pins = await pinCurrent(tx, input.applicationTypeKey, signal)
    if (!pins.ok) return err('not_published')
    const typeVersion = await getVersion(tx, pins.value.applicationType, signal)
    const typeBody = typeVersion?.body as ApplicationTypeBody
    if ((await checkApplicationType(tx, typeBody, signal)) !== null)
      return err('config_inconsistent')
    if (!(await intakeOpenNow(tx, typeBody.classification, signal))) {
      return err('not_published')
    }
    const lifecycle =
      typeBody.classification === undefined
        ? null
        : lifecycleForClassification(
            loadPack(),
            typeBody.classification,
            (await getLocalOptions(tx, signal)).facts,
          )
    if (lifecycle === null) {
      throw new AppError(
        ErrorIds.DB_INVARIANT,
        `Application type ${input.applicationTypeKey} names no lifecycle`,
      )
    }
    const prefix = typeBody.prefix
    const number = await nextNumber(tx, prefix, year)
    const [created] = await tx
      .insert(applications)
      .values({
        projectId: input.projectId,
        number,
        applicationTypeKey: input.applicationTypeKey,
        configPins: pins.value,
        lifecycleKey: lifecycle.key,
        lifecycleVersion: lifecycle.version,
        stateCategory: 'intake',
        createdBy: actor.userId,
      })
      .returning({ id: applications.id })
    const applicationId = created?.id ?? ''
    if (isBoardType(typeBody)) {
      await tx
        .insert(applicationParcels)
        .values({ applicationId, parcelId: project.parcelId, addedBy: actor.userId })
    }
    await linkRecordToParcel(
      tx,
      { recordKind: 'application', recordId: applicationId, parcelId: project.parcelId },
      signal,
    )
    await writeAudit(
      tx,
      {
        actor: { kind: 'user', userId: actor.userId },
        action: 'application.create',
        entityType: 'application',
        entityId: applicationId,
        after: { number, applicationTypeKey: input.applicationTypeKey },
      },
      signal,
    )
    return ok({ applicationId, number })
  })
}
