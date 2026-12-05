import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { KY_PACK } from '@packs/ky'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyMigrations } from '@/db/migrate'
import {
  applicationConditions,
  applications,
  boards,
  citationFinalOrders,
  citations,
  clocks,
  determinationAnswers,
  enforcementCases,
  operationOfLawOutcomes,
  projects,
  rtkRequests,
  townSettings,
} from '@/db/schema'
import { getStaffApplicationView } from '@/features/applications/staffApplicationView'
import { planWork } from '@/features/applications/workPlan'
import { getPublished } from '@/features/config/store'
import { LARKHAVEN_STORIES } from '@/features/demo/ky/larkhavenStories'
import { LARKHAVEN } from '@/features/demo/ky/larkhavenTown'
import { seedDemo } from '@/features/demo/seedDemo'
import { actorFor, TITLE_PREFIX } from '@/features/demo/seedPermitSupport'
import { loadMapAmendmentPanel } from '@/features/mapAmendments/panelView'
import { setActivePackForTest } from '@/features/packs/registry'
import { syncPackParcelIdFormats } from '@/features/parcels/syncPackFormats'
import { buildPermitPdf } from '@/features/permits/permitDocuments'
import { getTownSettings } from '@/features/town/settings'
import { makeEmptyDb, type TestDb } from '@/test/db'
import { demoSeedDeps, useDemoStoryClock } from '@/test/demoSeedDeps'
import { pdfWording } from '@/test/pdfWording'
import { addDays, type CivilDate, daysBetween } from '@/types/civilDate'

const signal = new AbortController().signal
const SEED_TODAY = '2026-11-05' as CivilDate
let handle: TestDb

beforeAll(async () => {
  useDemoStoryClock()
  setActivePackForTest(KY_PACK)
  handle = await makeEmptyDb()
  const migrated = await applyMigrations(handle.db, signal)
  if (!migrated.ok) throw new Error(migrated.error)
  await syncPackParcelIdFormats(handle.db, signal)
  await seedDemo(handle.db, signal, await demoSeedDeps())
}, 240_000)
afterAll(async () => {
  vi.useRealTimers()
  setActivePackForTest(null)
  await handle.drop()
})

async function story(title: string) {
  const [row] = await handle.db
    .select({ app: applications })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .where(eq(projects.title, `${TITLE_PREFIX} ${title}`))
  if (row === undefined) throw new Error(`missing story ${title}`)
  return row.app
}

async function clockOf(applicationId: string, ruleKey: string) {
  const [row] = await handle.db
    .select()
    .from(clocks)
    .where(and(eq(clocks.applicationId, applicationId), eq(clocks.ruleKey, ruleKey)))
  return row
}

function fixtureStrings(dir: string, files: string[], fields: string[]): Set<string> {
  const found = new Set<string>()
  for (const file of files) {
    const url = new URL(`../fixtures/${dir}${file}`, import.meta.url)
    const parsed = JSON.parse(readFileSync(fileURLToPath(url), 'utf8')) as GeoJSON.FeatureCollection
    for (const feature of parsed.features) {
      for (const field of fields) {
        const value = feature.properties?.[field]
        if (typeof value === 'string') found.add(value)
      }
    }
  }
  return found
}

describe('the Larkhaven demo town', () => {
  it('is a Kentucky city with its local options, boards and parcels', async () => {
    const town = await getTownSettings(handle.db, signal)
    expect(town.ok && town.value).toMatchObject({
      name: 'City of Larkhaven',
      stateCode: 'KY',
      records: { requireResidencyStatement: true },
    })
    expect(LARKHAVEN.county).toBe('Tessaly County')
    const options = await getPublished(handle.db, 'local_options', 'default', signal)
    expect(options?.body).toMatchObject({
      values: {
        commission_recommendation_days: '60',
        map_amendment_regime: 'krs_100_211',
        single_family_permits: true,
        code_enforcement_board: true,
        ceb_hears_zoning: false,
        expanded_plan_review: false,
      },
    })
    const names = (await handle.db.select({ name: boards.name }).from(boards)).map((b) => b.name)
    expect(names.sort()).toEqual([
      'Larkhaven Board of Adjustment',
      'Larkhaven City Council',
      'Larkhaven Code Enforcement Board',
      'Larkhaven Planning Commission',
    ])
    const [settings] = await handle.db.select().from(townSettings)
    expect(settings?.stateCode).toBe('KY')
  })

  it('shares no parcel id, owner or street with the Maine or NH demo fixtures', () => {
    const larkhaven = fixtureStrings(
      'ky/',
      ['larkhaven-parcels.geojson', 'larkhaven-roads.geojson', 'larkhaven-water.geojson'],
      ['PVA_ID', 'SITE_ADDR', 'OWNER', 'NAME'],
    )
    const others = new Set<string>([
      ...fixtureStrings(
        'me/',
        ['fernhollow-parcels.geojson', 'fernhollow-roads.geojson', 'fernhollow-water.geojson'],
        ['MAP_LOT', 'SITE_ADDR', 'OWNER', 'NAME'],
      ),
      ...fixtureStrings(
        '',
        [
          'abutter-parcels.geojson',
          'abutter-roads.geojson',
          'abutter-water.geojson',
          'alder-pond-parcels.geojson',
          'alder-pond-roads.geojson',
          'alder-pond-water.geojson',
        ],
        ['PID', 'MAP_LOT', 'SITE_ADDR', 'OWNER', 'NAME', 'ADDRESS', 'name', 'owner', 'address'],
      ),
    ])
    expect([...larkhaven].filter((value) => others.has(value))).toEqual([])
  })
})

describe('the Larkhaven stories', () => {
  it('has a rezoning before the council with its 90-day clock running', async () => {
    const app = await story(LARKHAVEN_STORIES.rezoningBeforeCouncil)
    expect(app.applicationTypeKey).toBe('MA')
    const clock = await clockOf(app.id, 'ky.ma.legislative')
    expect(clock?.status).toBe('running')
    const untilDue = daysBetween(SEED_TODAY, clock?.currentDue as CivilDate)
    expect(untilDue).toBeGreaterThanOrEqual(46)
    expect(untilDue).toBeLessThanOrEqual(50)
    const voted = addDays(clock?.currentDue as CivilDate, -90)
    expect(daysBetween(voted, SEED_TODAY)).toBeGreaterThanOrEqual(40)
    expect(daysBetween(voted, SEED_TODAY)).toBeLessThanOrEqual(44)
  })

  it('waits on the city council, not the commission, once the recommendation is recorded', async () => {
    const app = await story(LARKHAVEN_STORIES.rezoningBeforeCouncil)
    const staff = await actorFor(handle.db, 'staff', signal)
    const panel = await loadMapAmendmentPanel(handle.db, staff, app.id, signal)
    expect(panel?.legislativeWait).toEqual({
      boardName: 'Larkhaven City Council',
      transmitted: true,
    })
    const view = await getStaffApplicationView(handle.db, staff, app.id, new Date(), signal)
    if (view === null) throw new Error('missing view')
    const plan = planWork(
      view,
      {
        boardKind: 'planning_commission',
        acceptance: 'staff',
        boardName: 'Larkhaven Planning Commission',
        missingBoard: null,
        acceptanceMeetingId: null,
        acceptanceDate: null,
        acceptanceText: null,
        meetings: [],
        today: SEED_TODAY,
      },
      {
        reviewers: 0,
        abilities: new Set(),
        responsible: null,
        legislative: panel?.legislativeWait ?? null,
      },
    )
    expect(plan.now?.key).toBe('legislative.action')
    expect(plan.sentence).toContain('Waiting on: Larkhaven City Council.')
    expect(plan.sentence).not.toContain('Planning Commission')
  })

  it('has a rezoning that became final by operation of law', async () => {
    const app = await story(LARKHAVEN_STORIES.rezoningFinalByLaw)
    const outcomes = await handle.db
      .select()
      .from(operationOfLawOutcomes)
      .where(eq(operationOfLawOutcomes.applicationId, app.id))
    expect(outcomes).toHaveLength(1)
    expect(outcomes[0]).toMatchObject({ result: 'recommendation_final', trigger: 'automatic' })
    const voted = addDays(outcomes[0]?.legalEffectiveOn as CivilDate, -90)
    expect(daysBetween(voted, SEED_TODAY)).toBeGreaterThanOrEqual(100)
    expect(daysBetween(voted, SEED_TODAY)).toBeLessThanOrEqual(104)
  })

  it('has a conditional use issued with one condition and its annual review running', async () => {
    const app = await story(LARKHAVEN_STORIES.conditionalUse)
    expect(app.state).toBe('issued')
    const conditions = await handle.db
      .select()
      .from(applicationConditions)
      .where(eq(applicationConditions.applicationId, app.id))
    expect(conditions).toHaveLength(1)
    expect((await clockOf(app.id, 'ky.cup.annual_review'))?.status).toBe('running')
  })

  it('prints the zoning section and the conditions on the conditional use permit', async () => {
    const app = await story(LARKHAVEN_STORIES.conditionalUse)
    const pdf = await buildPermitPdf(handle.db, app.id, signal)
    if (!pdf.ok) throw new Error(pdf.error)
    const text = (await pdfWording(pdf.value)).replace(/\s+/g, ' ')
    expect(text).toContain('Larkhaven Zoning Ordinance 4.12(C)')
    expect(text).toMatch(/pick-?up/i)
  })

  it('has a commercial permit issued with the state plan review recorded as local', async () => {
    const app = await story(LARKHAVEN_STORIES.commercialPermit)
    expect(app.state).toBe('issued')
    expect(app.applicationTypeKey).toBe('BP')
    const [answer] = await handle.db
      .select()
      .from(determinationAnswers)
      .where(
        and(
          eq(determinationAnswers.applicationId, app.id),
          eq(determinationAnswers.determinationKey, 'ky.state_plan_review'),
        ),
      )
    expect(answer?.answer).toBe('local_building')
  })

  it('has a single-family permit under review', async () => {
    const app = await story(LARKHAVEN_STORIES.singleFamily)
    expect(app.applicationTypeKey).toBe('SF')
    expect(app.state).toBe('under_review')
  })

  it('has an open records request from a Kentucky resident with its response clock running', async () => {
    const rows = await handle.db.select().from(rtkRequests)
    const request = rows.find((r) => r.description === LARKHAVEN_STORIES.recordsRequest)
    expect(request?.residencyCategory).toBe('individual')
    expect(request?.number.startsWith('ORR-')).toBe(true)
    expect(request?.status).toBe('open')
    expect(request?.responseDue.startDate).toBe(request?.receivedOn)
    expect(
      daysBetween(request?.receivedOn as CivilDate, request?.responseDue.due as CivilDate),
    ).toBeGreaterThan(0)
    expect(daysBetween(SEED_TODAY, request?.responseDue.due as CivilDate)).toBeGreaterThanOrEqual(0)
  })

  it('has a tall grass citation with a final order by default and no appeal window', async () => {
    const [found] = await handle.db
      .select({ id: enforcementCases.id })
      .from(enforcementCases)
      .where(eq(enforcementCases.locationText, '9 Mill Creek Road'))
    if (found === undefined) throw new Error('missing tall grass case')
    const [citation] = await handle.db
      .select()
      .from(citations)
      .where(eq(citations.caseId, found.id))
    expect(citation?.status).toBe('final_order')
    const [order] = await handle.db
      .select()
      .from(citationFinalOrders)
      .where(eq(citationFinalOrders.citationId, citation?.id ?? ''))
    expect(order).toMatchObject({
      kind: 'default_no_response',
      appealWaived: true,
      appealDue: null,
    })
    expect(citation?.issuedOn).toBe(addDays(SEED_TODAY, -12))
  })
})

describe('running the Kentucky seed again', () => {
  it('adds no second copy of the stories', async () => {
    const before = await handle.db.select({ id: projects.id }).from(projects)
    const report = await seedDemo(handle.db, signal, await demoSeedDeps())
    expect(report).toMatchObject({ usersCreated: 0, permitsSeeded: false })
    expect(await handle.db.select({ id: projects.id }).from(projects)).toHaveLength(before.length)
  })
})
