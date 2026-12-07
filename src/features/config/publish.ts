import { and, eq, sql } from 'drizzle-orm'
import type { Db, Tx } from '@/db/client'
import { configVersions } from '@/db/schema'
import { transactionResult } from '@/db/transactionResult'
import { writeAudit } from '@/features/audit/writeAudit'
import type { Actor } from '@/features/auth/actor'
import { requireCapability } from '@/features/authz/capabilities'
import { CONFIG_KEY_ISSUE, type ConfigKind, isValidConfigKey } from '@/features/config/kinds'
import { type PublishError, runPublishChecks } from '@/features/config/publishChecks'
import {
  lockConfigKey,
  lockFactFit,
  nextVersionNumber,
  validateBody,
} from '@/features/config/store'
import { townToday } from '@/features/town/today'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'

export type { PublishError } from '@/features/config/publishChecks'

type VersionRow = typeof configVersions.$inferSelect

interface PublishedRow {
  row: VersionRow
  action: 'config.publish' | 'config.rollback'
  effectiveOn: CivilDate | undefined
}

async function publishRow(
  tx: Tx,
  actor: Actor,
  { row, action, effectiveOn }: PublishedRow,
  signal: AbortSignal,
): Promise<Result<{ version: number }, PublishError>> {
  const kind = row.kind as ConfigKind
  const checked = validateBody(kind, row.body)
  if (!checked.ok) return err({ invalid: checked.issues })
  await lockFactFit(tx, kind)
  const failure = await runPublishChecks(tx, kind, row.key, checked.body, signal)
  if (failure !== null) return err(failure)
  const [previous] = await tx
    .select()
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, row.kind),
        eq(configVersions.key, row.key),
        eq(configVersions.status, 'published'),
      ),
    )
  const inForceFrom = effectiveOn ?? (await townToday(tx, new Date(), signal))
  if (previous !== undefined) {
    await tx
      .update(configVersions)
      .set({ status: 'superseded' })
      .where(eq(configVersions.id, previous.id))
  }
  await tx
    .update(configVersions)
    .set({
      status: 'published',
      publishedBy: actor.userId,
      publishedAt: sql`now()`,
      effectiveOn: inForceFrom,
    })
    .where(eq(configVersions.id, row.id))
  await writeAudit(
    tx,
    {
      actor: { kind: 'user', userId: actor.userId },
      action,
      entityType: 'config_version',
      entityId: row.id,
      before: previous === undefined ? null : { version: previous.version, id: previous.id },
      after: {
        version: row.version,
        kind: row.kind,
        key: row.key,
        rolledBackFrom: row.rolledBackFrom,
        effectiveOn: inForceFrom,
      },
    },
    signal,
  )
  return ok({ version: row.version })
}

async function bodyIs(tx: Tx, versionId: string, body: unknown): Promise<boolean> {
  const [same] = await tx
    .select({ id: configVersions.id })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.id, versionId),
        sql`${configVersions.body} = ${JSON.stringify(body)}::jsonb`,
      ),
    )
  return same !== undefined
}

async function lockedDraft(tx: Tx, versionId: string): Promise<Result<VersionRow, PublishError>> {
  const [peek] = await tx.select().from(configVersions).where(eq(configVersions.id, versionId))
  if (peek === undefined) return err('not_draft')
  await lockConfigKey(tx, peek.kind as ConfigKind, peek.key)
  const [row] = await tx.select().from(configVersions).where(eq(configVersions.id, versionId))
  if (row?.status !== 'draft') return err('not_draft')
  if (!isValidConfigKey(row.key)) return err({ invalid: [CONFIG_KEY_ISSUE] })
  return ok(row)
}

export async function publishConfig(
  db: Db,
  actor: Actor,
  versionId: string,
  signal: AbortSignal,
  effectiveOn?: CivilDate,
): Promise<Result<{ version: number }, PublishError>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult(db, async (tx) => {
    const draft = await lockedDraft(tx, versionId)
    if (!draft.ok) return draft
    return await publishRow(
      tx,
      actor,
      { row: draft.value, action: 'config.publish', effectiveOn },
      signal,
    )
  })
}

export interface SavedDraft {
  versionId: string
  body: unknown
  effectiveOn?: CivilDate
}

export async function publishSavedDraft(
  db: Db,
  actor: Actor,
  saved: SavedDraft,
  signal: AbortSignal,
): Promise<Result<{ version: number }, PublishError | 'draft_changed'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<{ version: number }, PublishError | 'draft_changed'>(
    db,
    async (tx) => {
      const draft = await lockedDraft(tx, saved.versionId)
      if (!draft.ok) return draft
      if (!(await bodyIs(tx, draft.value.id, saved.body))) return err('draft_changed')
      return await publishRow(
        tx,
        actor,
        { row: draft.value, action: 'config.publish', effectiveOn: saved.effectiveOn },
        signal,
      )
    },
  )
}

export interface NewVersionInput {
  kind: ConfigKind
  key: string
  body: unknown
  rolledBackFrom?: number
  upstream?: { id: string; version: number }
  effectiveOn?: CivilDate
}

export async function publishNewVersion(
  tx: Tx,
  actor: Actor,
  input: NewVersionInput,
  action: 'config.publish' | 'config.rollback',
  signal: AbortSignal,
): Promise<Result<{ version: number; versionId: string }, PublishError>> {
  await lockConfigKey(tx, input.kind, input.key)
  await tx
    .delete(configVersions)
    .where(
      and(
        eq(configVersions.kind, input.kind),
        eq(configVersions.key, input.key),
        eq(configVersions.status, 'draft'),
      ),
    )
  const version = await nextVersionNumber(tx, input.kind, input.key)
  const [created] = await tx
    .insert(configVersions)
    .values({
      kind: input.kind,
      key: input.key,
      version,
      status: 'draft',
      body: input.body,
      rolledBackFrom: input.rolledBackFrom ?? null,
      upstreamTemplateId: input.upstream?.id ?? null,
      upstreamTemplateVersion: input.upstream?.version ?? null,
      createdBy: actor.userId,
    })
    .returning()
  if (created === undefined) return err({ invalid: [{ path: '', message: 'insert failed' }] })
  const published = await publishRow(
    tx,
    actor,
    { row: created, action, effectiveOn: input.effectiveOn },
    signal,
  )
  return published.ok ? ok({ version: published.value.version, versionId: created.id }) : published
}

export async function rollbackConfig(
  db: Db,
  actor: Actor,
  input: { kind: ConfigKind; key: string; toVersion: number },
  signal: AbortSignal,
): Promise<Result<{ version: number }, PublishError | 'no_such_version'>> {
  signal.throwIfAborted()
  const allowed = await requireCapability(db, actor.userId, 'config.edit', signal)
  if (!allowed.ok) return err('forbidden')
  return await transactionResult<{ version: number }, PublishError | 'no_such_version'>(
    db,
    async (tx) => {
      const [old] = await tx
        .select()
        .from(configVersions)
        .where(
          and(
            eq(configVersions.kind, input.kind),
            eq(configVersions.key, input.key),
            eq(configVersions.version, input.toVersion),
          ),
        )
      if (old === undefined) return err('no_such_version')
      const result = await publishNewVersion(
        tx,
        actor,
        {
          kind: input.kind,
          key: input.key,
          body: old.body,
          rolledBackFrom: old.version,
          upstream:
            old.upstreamTemplateId === null || old.upstreamTemplateVersion === null
              ? undefined
              : { id: old.upstreamTemplateId, version: old.upstreamTemplateVersion },
        },
        'config.rollback',
        signal,
      )
      return result.ok ? ok({ version: result.value.version }) : result
    },
  )
}
