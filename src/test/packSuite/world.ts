import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { configVersions, townSettings } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import { unmetItems } from '@/features/applications/documentChecklist'
import { documentItemsOf } from '@/features/applications/documentItemSchema'
import { acceptWithoutDocument } from '@/features/applications/documentItems'
import { attestationHash, submitApplication } from '@/features/applications/submitApplication'
import { renameBoard } from '@/features/boards/boardAdmin'
import { activeBoards } from '@/features/boards/townBoards'
import { adoptStarter } from '@/features/config/adoptStarter'
import type { ConfigKind } from '@/features/config/kindNames'
import { setActivePackForTest } from '@/features/packs/registry'
import type { ScenarioBoardName, ScenarioValues } from '@/features/packs/schema'
import type { ObjectStore } from '@/features/storage/objectStore'
import { makeApplication } from '@/test/applicationFixtures'
import { type BoardWorld, boardTypeBody, setupBoardWorld } from '@/test/boardFixtures'
import { appTypeBody, saveAndPublish } from '@/test/configFixtures'
import { makeTestStore } from '@/test/objectStore'
import { atSuiteTime } from '@/test/packSuite/clock'
import { packGateLines } from '@/test/packSuite/packGates'
import type { SuitePack } from '@/test/packSuite/suitePacks'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

export interface SuiteWorld extends BoardWorld {
  readonly suite: SuitePack
  readonly store: ObjectStore
}

async function nameBoards(
  db: Db,
  world: BoardWorld,
  names: readonly ScenarioBoardName[],
): Promise<void> {
  const current = await activeBoards(db)
  for (const wanted of names) {
    const board = current.find((candidate) => candidate.kind === wanted.kind)
    if (board === undefined) {
      throw new AppError(ErrorIds.DB_INVARIANT, `no active ${wanted.kind} board to name`)
    }
    if (board.name === wanted.name && board.shortName === wanted.shortName) continue
    const renamed = await renameBoard(
      db,
      world.admin,
      { boardId: board.id, name: wanted.name, shortName: wanted.shortName },
      signal,
    )
    if (!renamed.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `naming ${wanted.kind} failed: ${renamed.error}`)
    }
  }
}

export async function suiteWorld(db: Db, suite: SuitePack): Promise<SuiteWorld> {
  setActivePackForTest(suite.pack)
  const { world } = suite.scenarios
  const board = await setupBoardWorld(db, {
    pack: suite.pack,
    classificationKey: world.boardClassificationKey,
    buildingType: { ...world.buildingType, bindings: [...world.buildingType.bindings] },
    pbMeetings: [...world.meetingDates],
    zbaMeetings: [...world.meetingDates],
  })
  await db.update(townSettings).set({ name: world.townName }).where(eq(townSettings.id, 1))
  await nameBoards(db, board, world.boardNames)
  for (const config of world.configs) {
    await saveAndPublish(db, board.admin, config.kind as ConfigKind, config.key, config.body)
  }
  for (const type of suite.scenarios.types) {
    if ('starterId' in type.source) {
      const adopted = await adoptStarter(db, board.admin, type.source.starterId, signal)
      if (!adopted.ok) {
        throw new AppError(ErrorIds.DB_INVARIANT, `starter ${type.source.starterId} failed`, {
          error: JSON.stringify(adopted.error),
        })
      }
    } else {
      await saveAndPublish(db, board.admin, 'application_type', type.key, type.source.body)
    }
  }
  const { store } = await makeTestStore()
  return { ...board, suite, store }
}

export function suiteGateLines(world: SuiteWorld): { expected: string[]; registered: string[] } {
  return packGateLines(world.suite.pack)
}

export async function publishedTypeBody(db: Db, key: string): Promise<ApplicationTypeBody | null> {
  const [row] = await db
    .select({ body: configVersions.body })
    .from(configVersions)
    .where(
      and(
        eq(configVersions.kind, 'application_type'),
        eq(configVersions.key, key),
        eq(configVersions.status, 'published'),
      ),
    )
  return (row?.body as ApplicationTypeBody | undefined) ?? null
}

export async function applicationTypeClassification(db: Db, key: string): Promise<string | null> {
  return (await publishedTypeBody(db, key))?.classification ?? null
}

async function acceptDocumentsToFile(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  typeKey: string,
  values: ScenarioValues,
): Promise<void> {
  const body = await publishedTypeBody(db, typeKey)
  for (const item of unmetItems(documentItemsOf(body ?? {}), ['to_file'], values)) {
    const accepted = await acceptWithoutDocument(
      db,
      world.staff,
      { applicationId, itemKey: item.key, reason: 'Seen at the counter.' },
      signal,
    )
    if (!accepted.ok) {
      throw new AppError(ErrorIds.DB_INVARIANT, `document ${item.key} not accepted`)
    }
  }
}

export function attestationTextOf(suite: SuitePack, typeKey: string): string {
  const type = suite.scenarios.types.find((candidate) => candidate.key === typeKey)
  if (type !== undefined) {
    if ('body' in type.source) return type.source.body.attestationText
    const starterId = type.source.starterId
    const starter = suite.pack.starters.find((candidate) => candidate.id === starterId)
    if (starter === undefined) {
      throw new AppError(ErrorIds.DB_INVARIANT, `no starter ${starterId}`)
    }
    return starter.applicationType.attestationText
  }
  if (typeKey === 'BP') return appTypeBody().attestationText
  if (typeKey === 'VAR') {
    return boardTypeBody(suite.scenarios.world.boardClassificationKey, 'VAR', 'VAR', {}, suite.pack)
      .attestationText
  }
  throw new AppError(ErrorIds.DB_INVARIANT, `no application type ${typeKey} in the suite`)
}

export async function submitScenario(
  db: Db,
  world: SuiteWorld,
  input: { typeKey: string; receivedOn: CivilDate; values: ScenarioValues },
): Promise<string> {
  const now = atSuiteTime(input.receivedOn)
  const made = await makeApplication(db, world, {}, now, input.typeKey)
  await acceptDocumentsToFile(db, world, made.applicationId, input.typeKey, input.values)
  const submitted = await submitApplication(
    db,
    world.applicant,
    {
      applicationId: made.applicationId,
      values: { ...input.values },
      attestation: {
        statementSha256: attestationHash(attestationTextOf(world.suite, input.typeKey)),
      },
    },
    signal,
    now,
  )
  if (!submitted.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `submit failed: ${JSON.stringify(submitted.error)}`)
  }
  return made.applicationId
}
