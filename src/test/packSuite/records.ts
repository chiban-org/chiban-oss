import { count, eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { rtkRequests, users } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { acknowledgementEnabled } from '@/features/packs/vocabulary'
import { exemptionChoices } from '@/features/rtk/exemptions'
import { rtkRequestFacets } from '@/features/rtk/requestList'
import { requestChipGroups } from '@/features/rtk/requestListChips'
import { readRequestsView } from '@/features/rtk/requestListParams'
import { logRequest, type RtkRequestView, rtkRequestView } from '@/features/rtk/requests'
import { buildResponseLetter } from '@/features/rtk/responseLetter'
import { recordFirstResponse } from '@/features/rtk/responses'
import { formatCivilDate } from '@/lib/formatDate'
import { atSuiteTime } from '@/test/packSuite/clock'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import { requestRows } from '@/test/packSuite/renderCases'
import type { SuiteWorld } from '@/test/packSuite/world'
import { staffActor } from '@/test/parcels'
import { pdfWording } from '@/test/pdfWording'
import type { CivilDate } from '@/types/civilDate'

const CUSTODIAN_NAME = 'Corin Custodian'
const REQUESTER_NAME = 'Rowan Ashby'
const SATURDAY_RECEIVED_ON = '2026-11-07' as CivilDate
const HOLIDAY_WEEK_RECEIVED_ON = '2026-11-09' as CivilDate
const LATE_RESPONSE_ON = '2026-12-04' as CivilDate
const signal = new AbortController().signal

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

async function requireFreshRequestNumbers(db: Db): Promise<void> {
  const [row] = await db.select({ n: count() }).from(rtkRequests)
  if ((row?.n ?? 0) !== 0) {
    throw new AppError(
      ErrorIds.DB_INVARIANT,
      'recordsPin needs a fresh database: request numbers depend on earlier requests',
    )
  }
}

async function custodianOf(db: Db): Promise<Actor> {
  const custodian = await staffActor(db, 'records_custodian')
  await db.update(users).set({ displayName: CUSTODIAN_NAME }).where(eq(users.id, custodian.userId))
  return custodian
}

async function logOn(
  db: Db,
  custodian: Actor,
  receivedOn: CivilDate,
  description: string,
): Promise<string> {
  const logged = await logRequest(
    db,
    custodian,
    { receivedOn, receivedVia: 'email', requesterName: REQUESTER_NAME, description },
    signal,
    atSuiteTime(receivedOn),
  )
  return must(logged, 'logging the request').requestId
}

async function viewOn(
  db: Db,
  custodian: Actor,
  requestId: string,
  on: CivilDate,
): Promise<RtkRequestView> {
  return must(await rtkRequestView(db, custodian, requestId, on, signal), 'reading the request')
}

async function statusChipLabels(db: Db, custodian: Actor, on: CivilDate): Promise<string[]> {
  const facets = await rtkRequestFacets(db, custodian, { filters: {}, today: on }, signal)
  const group = requestChipGroups(readRequestsView({}).params, facets).find(
    (candidate) => candidate.label === 'Status',
  )
  return group?.chips.map((chip) => chip.label) ?? []
}

async function letterLines(db: Db, requestId: string, on: CivilDate): Promise<string[][]> {
  const wording = await pdfWording(
    await buildResponseLetter(db, requestId, signal, { now: atSuiteTime(on) }),
  )
  return wording
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => [line])
}

export async function recordsPin(db: Db, world: SuiteWorld): Promise<string> {
  await requireFreshRequestNumbers(db)
  const { receivedOn, secondReceivedOn, respondedOn, statedDate, inspection } =
    world.suite.scenarios.records
  const custodian = await custodianOf(db)
  const sections: PinSection[] = []

  const firstId = await logOn(db, custodian, receivedOn, 'Minutes of the drainage meetings')
  const first = await viewOn(db, custodian, firstId, receivedOn)
  sections.push({
    title: `First request on ${formatCivilDate(receivedOn)}`,
    rows: requestRows(first),
  })

  if (acknowledgementEnabled()) {
    must(
      await recordFirstResponse(
        db,
        world.store,
        custodian,
        { requestId: firstId, kind: 'acknowledged', respondedOn },
        signal,
        atSuiteTime(respondedOn),
      ),
      'acknowledging the first request',
    )
    sections.push({
      title: 'Acknowledged',
      rows: requestRows(await viewOn(db, custodian, firstId, respondedOn)),
    })
  }

  const secondId = await logOn(db, custodian, secondReceivedOn, 'Road crew work orders')
  sections.push({
    title: `Second request on ${formatCivilDate(secondReceivedOn)}`,
    rows: requestRows(await viewOn(db, custodian, secondId, secondReceivedOn)),
  })

  must(
    await recordFirstResponse(
      db,
      world.store,
      custodian,
      {
        requestId: secondId,
        kind: 'time_statement',
        respondedOn,
        timeStatement: {
          statedDate,
          delayReason: 'The records are in the off-site archive.',
          costEstimate: [],
          ...(inspection === undefined
            ? {}
            : { inspectionPlace: inspection.place, inspectionTime: inspection.time }),
        },
      },
      signal,
      atSuiteTime(respondedOn),
    ),
    'stating the time needed',
  )
  const stated = await viewOn(db, custodian, secondId, respondedOn)
  sections.push({
    title: 'Time statement',
    rows: [
      ...requestRows(stated),
      ['Status filters', ...(await statusChipLabels(db, custodian, respondedOn))],
    ],
  })
  const saturdayId = await logOn(db, custodian, SATURDAY_RECEIVED_ON, 'Cemetery lot deeds')
  sections.push({
    title: `Saturday request on ${formatCivilDate(SATURDAY_RECEIVED_ON)}`,
    rows: requestRows(await viewOn(db, custodian, saturdayId, SATURDAY_RECEIVED_ON)),
  })
  const holidayId = await logOn(db, custodian, HOLIDAY_WEEK_RECEIVED_ON, 'Snow plow contracts')
  sections.push({
    title: `Holiday week request on ${formatCivilDate(HOLIDAY_WEEK_RECEIVED_ON)}`,
    rows: requestRows(await viewOn(db, custodian, holidayId, HOLIDAY_WEEK_RECEIVED_ON)),
  })
  must(
    await recordFirstResponse(
      db,
      world.store,
      custodian,
      {
        requestId: saturdayId,
        kind: 'website_reference',
        respondedOn: LATE_RESPONSE_ON,
        websiteUrl: 'https://records.example.org/cemetery',
      },
      signal,
      atSuiteTime(LATE_RESPONSE_ON),
    ),
    'responding late',
  )
  sections.push({
    title: `Late response on ${formatCivilDate(LATE_RESPONSE_ON)}`,
    rows: requestRows(await viewOn(db, custodian, saturdayId, LATE_RESPONSE_ON)),
  })
  sections.push({
    title: 'Time statement letter',
    rows: await letterLines(db, secondId, respondedOn),
    ordered: true,
  })

  sections.push({
    title: 'Exemptions offered',
    rows: exemptionChoices().map((choice) => [choice.label]),
  })
  return renderPin(sections)
}
