import { asc, eq, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { configVersions, users } from '@/db/schema'
import { FIELD_LABELS } from '@/features/config/fieldLabels'
import { type ConfigKind, TownRuleSettingBodySchema } from '@/features/config/kinds'
import { skeletonBodyFor } from '@/features/config/skeletons'
import { type FieldChange, versionChanges } from '@/features/config/versionChanges'
import { normaliseLocalOptions } from '@/features/localOptions/evaluate'
import { localOptionChanges } from '@/features/localOptions/historyLabels'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { loadPack } from '@/features/packs/loadPack'
import { DOCUMENT_KINDS } from '@/features/templates/kinds/documentKinds'
import { TEMPLATE_KINDS, type TemplateKind } from '@/features/templates/templateSchema'

export interface KeyRow {
  key: string
  label: string | null
  publishedVersion: number | null
  hasDraft: boolean
  inUseValue?: string
  documentKind?: string
}

function stringField(body: unknown, field: string): string | null {
  if (typeof body !== 'object' || body === null) return null
  const value: unknown = new Map(Object.entries(body)).get(field)
  return typeof value === 'string' && value !== '' ? value : null
}

export function labelOfBody(kind: ConfigKind, body: unknown): string | null {
  if (kind !== 'town_rule_setting') return stringField(body, 'label')
  const ruleKey = stringField(body, 'ruleKey')
  return loadPack().rules.find((r) => r.key === ruleKey)?.label ?? null
}

export function inUseValueOf(kind: ConfigKind, body: unknown): string | null {
  if (kind !== 'town_rule_setting') return null
  const parsed = TownRuleSettingBodySchema.safeParse(body)
  if (!parsed.success) return null
  const rule = loadPack().rules.find((r) => r.key === parsed.data.ruleKey)
  const unit =
    rule?.kind === 'town_setting' ? rule.unit : rule?.kind === 'clock' ? rule.length.unit : null
  return unit === null
    ? String(parsed.data.value)
    : `${String(parsed.data.value)} ${unit.replaceAll('_', ' ')}`
}

function isTemplateKind(value: string | null): value is TemplateKind {
  return TEMPLATE_KINDS.some((k) => k === value)
}

export function documentKindLabel(kind: ConfigKind, body: unknown): string | null {
  if (kind !== 'template') return null
  const value = stringField(body, 'kind')
  return isTemplateKind(value) ? DOCUMENT_KINDS[value].label : null
}

export async function listKeysOfKind(
  db: DbOrTx,
  kind: ConfigKind,
  signal: AbortSignal,
): Promise<KeyRow[]> {
  signal.throwIfAborted()
  const rows = await db
    .select()
    .from(configVersions)
    .where(eq(configVersions.kind, kind))
    .orderBy(asc(configVersions.key), asc(configVersions.version))
  const byKey = new Map<string, KeyRow>()
  for (const row of rows) {
    const held = byKey.get(row.key) ?? {
      key: row.key,
      label: null,
      publishedVersion: null,
      hasDraft: false,
    }
    if (row.status === 'published') {
      held.publishedVersion = row.version
      const inUse = inUseValueOf(kind, row.body)
      if (inUse !== null) held.inUseValue = inUse
    }
    if (row.status === 'draft') held.hasDraft = true
    if (row.status !== 'superseded') {
      held.label ??= labelOfBody(kind, row.body)
      const documentKind = documentKindLabel(kind, row.body)
      if (documentKind !== null) held.documentKind ??= documentKind
    }
    byKey.set(row.key, held)
  }
  return [...byKey.values()]
}

export interface VersionRowView {
  id: string
  version: number
  status: 'draft' | 'published' | 'superseded'
  publishedBy: string | null
  publishedAt: Date | null
  upstream: { id: string; version: number } | null
  rolledBackFrom: number | null
  changes?: { from: number; items: FieldChange[] }
}

function editorBody(kind: ConfigKind, body: unknown): unknown {
  if (kind !== 'local_options') return body
  return normaliseLocalOptions(body as LocalOptionsBody, loadPack().localOptions)
}

function changesFor(kind: ConfigKind, previous: unknown, next: unknown): FieldChange[] {
  if (kind === 'local_options') {
    return localOptionChanges(previous, next, loadPack().localOptions)
  }
  return versionChanges(previous, next, FIELD_LABELS[kind])
}

export interface EditorState {
  body: unknown
  versions: VersionRowView[]
}

export async function getEditorState(
  db: DbOrTx,
  kind: ConfigKind,
  key: string,
  signal: AbortSignal,
): Promise<EditorState> {
  signal.throwIfAborted()
  const rows = await db
    .select({ v: configVersions, publisher: users.displayName })
    .from(configVersions)
    .leftJoin(users, eq(users.id, configVersions.publishedBy))
    .where(sql`${configVersions.kind} = ${kind} and ${configVersions.key} = ${key}`)
    .orderBy(sql`${configVersions.version} desc`)
  const versions = rows.map(({ v, publisher }, index) => {
    const older = rows[index + 1]
    return {
      id: v.id,
      version: v.version,
      status: v.status,
      publishedBy: publisher,
      publishedAt: v.publishedAt,
      upstream:
        v.upstreamTemplateId === null || v.upstreamTemplateVersion === null
          ? null
          : { id: v.upstreamTemplateId, version: v.upstreamTemplateVersion },
      rolledBackFrom: v.rolledBackFrom,
      ...(older === undefined
        ? {}
        : {
            changes: {
              from: older.v.version,
              items: changesFor(kind, older.v.body, v.body),
            },
          }),
    }
  })
  const draft = rows.find((r) => r.v.status === 'draft')
  const published = rows.find((r) => r.v.status === 'published')
  const body = draft?.v.body ?? published?.v.body ?? (await skeletonBodyFor(db, kind, key))
  return { body: editorBody(kind, body), versions }
}
