import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sql } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { SEED_ACTOR, seedProject } from '@/test/migrationSeeds'

const DRIZZLE_FOLDER = path.resolve(process.cwd(), 'drizzle')
const STATEMENT_BREAKPOINT = '--> statement-breakpoint'

interface Journal {
  entries: { idx: number; tag: string }[]
}

async function readJournal(folder: string): Promise<Journal> {
  return JSON.parse(await readFile(path.join(folder, 'meta', '_journal.json'), 'utf8')) as Journal
}

function entryWithSuffix(journal: Journal, tagSuffix: string): { idx: number; tag: string } {
  const found = journal.entries.find((e) => e.tag.endsWith(tagSuffix))
  if (found === undefined)
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      `no migration ending with ${tagSuffix} in the journal`,
    )
  return found
}

export async function migrationsBefore(tagSuffix: string): Promise<string> {
  const target = await mkdtemp(path.join(tmpdir(), 'migrations-'))
  await cp(DRIZZLE_FOLDER, target, { recursive: true })
  const journal = await readJournal(target)
  const first = entryWithSuffix(journal, tagSuffix)
  journal.entries = journal.entries.filter((e) => e.idx < first.idx)
  await writeFile(path.join(target, 'meta', '_journal.json'), JSON.stringify(journal))
  return target
}

export async function seedApplicationRows(
  db: Db,
  applicationIds: readonly string[],
): Promise<void> {
  const projectId = await seedProject(db)
  const withCategory = await hasStateCategory(db)
  for (const [index, id] of applicationIds.entries()) {
    const number = `SEED-${index + 1}`
    await db.execute(
      withCategory
        ? sql`insert into applications (id, project_id, number, application_type_key, config_pins, created_by, state_category)
            values (${id}, ${projectId}, ${number}, 'SEED', '{}'::jsonb, ${SEED_ACTOR}, 'intake')`
        : sql`insert into applications (id, project_id, number, application_type_key, config_pins, created_by)
            values (${id}, ${projectId}, ${number}, 'SEED', '{}'::jsonb, ${SEED_ACTOR})`,
    )
  }
}

async function hasStateCategory(db: Db): Promise<boolean> {
  const found = await db.execute(
    sql`select 1 from information_schema.columns where table_name = 'applications' and column_name = 'state_category'`,
  )
  return found.rows.length > 0
}

export async function replayMigration(db: Db, tagSuffix: string): Promise<void> {
  const { tag } = entryWithSuffix(await readJournal(DRIZZLE_FOLDER), tagSuffix)
  const text = await readFile(path.join(DRIZZLE_FOLDER, `${tag}.sql`), 'utf8')
  for (const statement of text.split(STATEMENT_BREAKPOINT)) {
    if (statement.trim() !== '') await db.execute(sql.raw(statement))
  }
}
