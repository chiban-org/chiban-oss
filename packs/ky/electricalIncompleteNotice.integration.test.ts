import { and, eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { documents, incompleteNotices } from '@/db/schema'
import type { ScenarioValues } from '@/features/packs/schema'
import { useSuiteClock } from '@/test/packSuite/clock'
import { SUITE_PACKS } from '@/test/packSuite/suitePacks'
import { type SuiteWorld, submitScenario, suiteWorld } from '@/test/packSuite/world'
import { actionHarness } from '@/test/testHarness/actions'
import type { CivilDate } from '@/types/civilDate'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock('@/features/mail/transport', () => import('@/test/testHarness/actions/mocks/mailTransport'))
vi.mock(
  '@/features/storage/objectStore',
  () => import('@/test/testHarness/actions/mocks/objectStore'),
)

const { sendIncompleteNoticeAction } = await import(
  '@/app/(staff)/staff/applications/[applicationId]/incompleteNoticeActions'
)

const h = actionHarness()
h.useObjectStore()
useSuiteClock()
const suite = SUITE_PACKS.find((s) => s.id === 'ky')
const RECEIVED = '2027-03-01' as CivilDate
let world: SuiteWorld

beforeAll(async () => {
  if (suite === undefined) throw new AppError(ErrorIds.DB_INVARIANT, 'no ky suite pack')
  world = await suiteWorld(h.db, suite)
}, 120_000)

async function documentCount(applicationId: string): Promise<number> {
  const attached = await h.db
    .select({ id: documents.id })
    .from(documents)
    .where(and(eq(documents.recordKind, 'application'), eq(documents.recordId, applicationId)))
  return attached.length
}

async function sendFor(typeKey: string, values: ScenarioValues) {
  const applicationId = await submitScenario(h.db, world, { typeKey, receivedOn: RECEIVED, values })
  const before = await documentCount(applicationId)
  h.signIn(world.staff)
  const result = await sendIncompleteNoticeAction(
    h.form({ applicationId, reason: 'The plan sheet for the panel is missing.' }),
  )
  const notices = await h.db
    .select({ id: incompleteNotices.id })
    .from(incompleteNotices)
    .where(eq(incompleteNotices.applicationId, applicationId))
  return {
    result,
    notices: notices.length,
    documents: (await documentCount(applicationId)) - before,
  }
}

describe('an incompleteness notice on a Kentucky permit', () => {
  it('is sent on a building permit', async () => {
    expect(await sendFor('BP', suite?.scenarios.intake.values ?? {})).toMatchObject({
      result: { ok: true },
      notices: 1,
      documents: 1,
    })
  }, 120_000)

  it('is not taken by an electrical permit, which has no completeness review', async () => {
    expect(await sendFor('EL', suite?.scenarios.permit.values ?? {})).toEqual({
      result: { ok: false, error: 'This kind of application does not take an incomplete notice.' },
      notices: 0,
      documents: 0,
    })
  }, 120_000)
})
