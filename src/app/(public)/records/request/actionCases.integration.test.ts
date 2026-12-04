import { expect, vi } from 'vitest'
import { rtkRequests } from '@/db/schema'
import { refuseField } from '@/server/formInput'
import type { FieldSpec } from '@/test/testHarness/actions'
import { actionHarness, PORTAL_REFUSALS, phone, text } from '@/test/testHarness/actions'
import { describeAnonymousCases } from '@/test/testHarness/actions/anonymousCases'

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('@/features/mail/transport', () => import('@/test/testHarness/actions/mocks/mailTransport'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))

const { submitRecordsRequestAction } = await import('./actions')

const h = actionHarness()

const email: FieldSpec = {
  required: true,
  variants: [{ kind: 'letters', label: 'as letters', value: 'not-an-email' }],
}

const COPY = new Map([
  ['description', 'Enter the records you are asking for.'],
  ['email', 'Enter your email address.'],
  ['phone', 'Enter your phone with 7 to 15 digits.'],
])

const TOO_LONG = new Map([
  ['description', 'Enter the records you are asking for of 5000 characters or fewer.'],
  ['requesterName', 'Enter your name of 200 characters or fewer.'],
  ['residencyCategory', 'Enter your statement of 100 characters or fewer.'],
])

function invalidCopy(field: string, kind: string): string {
  if (kind === 'too_long') return TOO_LONG.get(field) ?? ''
  if (field === 'email' && kind === 'letters')
    return 'Enter your email address like name@example.com.'
  return COPY.get(field) ?? ''
}

describeAnonymousCases(h, 'submitRecordsRequestAction', {
  invoke: submitRecordsRequestAction,
  input: () => ({
    email: 'jordan@example.test',
    description: 'Septic plans for 14 Birch Lane',
    requesterName: 'Jordan Reyes',
    phone: '603-555-0100',
    residencyCategory: 'resident',
  }),
  fields: {
    description: text({ required: true, max: 5000 }),
    requesterName: text({ max: 200 }),
    email,
    phone: phone(),
    residencyCategory: text({ max: 100 }),
  },
  refusals: {
    csrf: PORTAL_REFUSALS.csrf,
    checkOnly: PORTAL_REFUSALS.checkOnly,
    invalid: (v) => refuseField(v.field, invalidCopy(v.field, v.kind)),
  },
  accepted: async (result, { db, written }) => {
    expect(result).toEqual({
      redirectsTo: expect.stringMatching(
        /^\/records\/request\/received\?ref=RK-\d{4}-\d+&due=\d{4}-\d{2}-\d{2}&emailed=1$/,
      ),
    })
    const rows = await db.select().from(rtkRequests)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ receivedVia: 'portal', requesterName: 'Jordan Reyes' })
    expect(h.mail.sent.map((m) => m.to)).toEqual(['jordan@example.test'])
    expect(written).toContain('rtk_requests')
  },
})
