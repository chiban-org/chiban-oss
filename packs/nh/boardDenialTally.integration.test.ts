import { vi } from 'vitest'
import { describeBoardDenials } from '@/test/boardTallyCases'
import { useSuiteClock } from '@/test/packSuite/clock'
import { actionHarness } from '@/test/testHarness/actions'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock('@/features/mail/transport', () => import('@/test/testHarness/actions/mocks/mailTransport'))

const { recordDecisionAction } = await import('@/app/(staff)/staff/boards/hearings/decisionActions')

const h = actionHarness()
useSuiteClock()
describeBoardDenials('nh', h, recordDecisionAction, ['rehearing_denied'])
