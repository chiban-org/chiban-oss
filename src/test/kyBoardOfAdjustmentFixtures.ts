import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { KY_PACK } from '@packs/ky'
import { KY_SCENARIOS, KY_TEST_CONTACTS } from '@packs/ky/scenarios'
import { KY_MA_TYPE } from '@packs/ky/scenarios/mapAmendmentCases'
import { and, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { applications, boardMeetings, gisLayers, hearings } from '@/db/schema'
import { setApplicantParcels } from '@/features/abutters/applicantParcels'
import { issueList } from '@/features/abutters/issue'
import { generateList } from '@/features/abutters/lists'
import { boardIdOf } from '@/features/boards/townBoards'
import { recordDetermination } from '@/features/determinations/record'
import type { LayerKey } from '@/features/gis/exceptionKinds'
import { runImport } from '@/features/gis/import/runImport'
import { scheduleHearing } from '@/features/hearings/hearings'
import type { ScenarioDetermination } from '@/features/packs/schema'
import { resolveParcelId } from '@/features/parcels/resolveParcelId'
import { syncPackParcelIdFormats } from '@/features/parcels/syncPackFormats'
import { TOWN_PROFILE_SKELETON } from '@/features/town/profileSchema'
import { boardTypeBody } from '@/test/boardFixtures'
import { saveAndPublish } from '@/test/configFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import type { SuitePack } from '@/test/packSuite/suitePacks'
import { type SuiteWorld, submitScenario, suiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

const LAYERS: { key: LayerKey; file: string; mapping: object }[] = [
  {
    key: 'parcels',
    file: 'larkhaven-parcels.geojson',
    mapping: {
      primaryId: { field: 'PVA_ID', format: 'pva_map', padNumeric: false },
      extraIds: [],
      siteAddress: { fields: ['SITE_ADDR'] },
      ownerName: 'OWNER',
      mailingAddress: { fields: ['MAIL_ADDR'] },
    },
  },
  {
    key: 'roads',
    file: 'larkhaven-roads.geojson',
    mapping: { sourceKey: 'ROAD_ID', name: 'NAME' },
  },
  {
    key: 'water',
    file: 'larkhaven-water.geojson',
    mapping: { sourceKey: 'WATER_ID', name: 'NAME' },
  },
]

function features(file: string) {
  const url = new URL(`../features/demo/fixtures/ky/${file}`, import.meta.url)
  const raw = readFileSync(fileURLToPath(url), 'utf8')
  return (JSON.parse(raw) as GeoJSON.FeatureCollection).features.map((f, i) => ({
    rowRef: String(i),
    properties: f.properties ?? {},
    geometry: f.geometry,
  }))
}

export const KY_BOA_SUITE: SuitePack = {
  id: 'ky',
  pack: KY_PACK,
  scenarios: {
    ...KY_SCENARIOS,
    world: { ...KY_SCENARIOS.world, boardClassificationKey: 'ky.boa_admin_appeal' },
    types: [
      KY_MA_TYPE,
      ...(
        [
          ['CU', 'ky.boa_conditional_use'],
          ['AA', 'ky.boa_admin_appeal'],
          ['PP', 'ky.plat_preliminary'],
          ['FP', 'ky.plat_final'],
          ['SF', 'ky.bp_single_family'],
        ] as const
      ).map(([key, classification]) => ({
        key,
        source: { body: boardTypeBody(classification, key, key, {}, KY_PACK) },
      })),
    ],
  },
}

export async function larkhavenWorld(db: Db): Promise<SuiteWorld> {
  const world = await suiteWorld(db, KY_BOA_SUITE)
  await syncPackParcelIdFormats(db, signal)
  for (const layer of LAYERS) {
    await db.update(gisLayers).set({ mapping: layer.mapping }).where(eq(gisLayers.key, layer.key))
    const imported = await runImport(
      db,
      { kind: 'user', userId: world.staff.userId },
      {
        layerKey: layer.key,
        adapter: 'file_geojson',
        features: features(layer.file),
        fullLayer: true,
      },
      signal,
    )
    if (!imported.ok) throw new AppError(ErrorIds.DB_INVARIANT, `import ${layer.key} failed`)
  }
  await saveAndPublish(db, world.admin, 'regional_contacts', 'default', {
    ...KY_TEST_CONTACTS,
    agencies: {},
  })
  await saveAndPublish(db, world.admin, 'town_profile', 'default', {
    ...TOWN_PROFILE_SKELETON,
    officeName: 'Planning and Zoning Office',
    addressLines: ['Larkhaven City Hall', '210 Main Street', 'Larkhaven, KY 40000'],
  })
  return world
}

export async function larkhavenParcel(db: Db, pva: string): Promise<string> {
  const found = await resolveParcelId(db, { format: 'pva_map', value: pva }, signal)
  if (!found.ok) throw new AppError(ErrorIds.DB_INVARIANT, `no parcel ${pva}`)
  return found.value.parcelId
}

export async function filedOnParcel(
  db: Db,
  world: SuiteWorld,
  input: {
    typeKey: string
    receivedOn: CivilDate
    pva: string
    values?: Record<string, string>
    determinations?: readonly ScenarioDetermination[]
  },
): Promise<string> {
  const id = await submitScenario(db, world, {
    typeKey: input.typeKey,
    receivedOn: input.receivedOn,
    values: { classification: 'nonresidential', ...input.values },
  })
  const set = await setApplicantParcels(
    db,
    world.staff,
    { applicationId: id, parcelIds: [await larkhavenParcel(db, input.pva)] },
    signal,
  )
  if (!set.ok) throw new AppError(ErrorIds.DB_INVARIANT, 'applicant parcels failed')
  const [row] = await db
    .select({ values: applications.values })
    .from(applications)
    .where(eq(applications.id, id))
  await db
    .update(applications)
    .set({
      values: {
        ...(row?.values as Record<string, unknown> | undefined),
        applicant_mailing_address: 'PO Box 412, Larkhaven, KY 40000',
      },
    })
    .where(eq(applications.id, id))
  for (const determination of input.determinations ?? []) {
    const recorded = await recordDetermination(
      db,
      world.staff,
      {
        applicationId: id,
        key: determination.key,
        answer: determination.answer,
        reason: '',
        supplierKey: null,
      },
      signal,
      atSuiteTime(input.receivedOn),
    )
    if (!recorded.ok) throw new AppError(ErrorIds.DB_INVARIANT, `determination: ${recorded.error}`)
  }
  const now = atSuiteTime(input.receivedOn)
  const made = await generateList(db, world.staff, { applicationId: id }, signal, now)
  if (!made.ok) throw new AppError(ErrorIds.DB_INVARIANT, `generate: ${JSON.stringify(made)}`)
  const issued = await issueList(db, world.staff, { listId: made.value.listId }, signal, now)
  if (!issued.ok) throw new AppError(ErrorIds.DB_INVARIANT, `issue: ${JSON.stringify(issued)}`)
  return id
}

export async function hearingOn(
  db: Db,
  world: SuiteWorld,
  applicationId: string,
  meetingId: string,
): Promise<{ hearingId: string; noticeSetId: string }> {
  const scheduled = await scheduleHearing(
    db,
    world.staff,
    { applicationId, meetingId, kind: 'public_hearing' },
    signal,
  )
  if (!scheduled.ok)
    throw new AppError(ErrorIds.DB_INVARIANT, `schedule: ${JSON.stringify(scheduled.error)}`)
  const [hearing] = await db
    .select({ noticeSetId: hearings.noticeSetId })
    .from(hearings)
    .where(eq(hearings.id, scheduled.value.hearingId))
  if (hearing === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no hearing row')
  return { hearingId: scheduled.value.hearingId, noticeSetId: hearing.noticeSetId }
}

export async function boardMeetingOn(
  db: Db,
  on: CivilDate,
  kind: 'board_of_adjustment' | 'planning_commission' = 'board_of_adjustment',
): Promise<string> {
  const [meeting] = await db
    .select({ id: boardMeetings.id })
    .from(boardMeetings)
    .where(
      and(eq(boardMeetings.meetingDate, on), eq(boardMeetings.boardId, await boardIdOf(db, kind))),
    )
  if (meeting === undefined) throw new AppError(ErrorIds.DB_INVARIANT, `no meeting on ${on}`)
  return meeting.id
}
