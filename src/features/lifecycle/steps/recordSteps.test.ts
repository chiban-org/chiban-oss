import { describe, expect, it } from 'vitest'
import { FormFieldSchema } from '@/features/forms/formSchema'
import type { StepAction } from './params'
import { STEP_PAYLOAD_KEYS } from './payloads'
import { HEARING, LETTER, NOTICE, PAYMENT, SERVICE, TRANSMITTAL } from './recordSteps'
import { COMPLETENESS, REVIEW_REQUEST, STAFF_ACTION } from './staffSteps'
import { FULL_PARAMS, payloadKeysOf } from './stepTestSupport'
import type { StepTypeDef } from './types'

const DOC_ID = '3f2b8c1e-5d4a-4b7e-9c10-2a6f8e1d4b73'
const HEARING_ID = '7a1d9e44-0c52-4f3b-8a6e-5b2c1d9f7e08'

const request = {
  requested_on: '2027-02-18',
  requested_by: 'aggrieved_person',
  requester_name: ' Ada Moss ',
  status: 'certified',
  document_id: DOC_ID,
}

const staffParams: StepAction = { type: 'staff_action', outcomes: ['grant'] }

describe('record and staff step types', () => {
  it('takes an outcome only when the params list outcomes', () => {
    const listed = STAFF_ACTION.payloadSchema(staffParams)
    expect(listed.safeParse({ acted_on: '2027-01-15', outcome: 'grant' }).success).toBe(true)
    expect(listed.safeParse({ acted_on: '2027-01-15', outcome: 'deny' }).success).toBe(false)
    const bare = STAFF_ACTION.payloadSchema({ type: 'staff_action' })
    expect(bare.safeParse({ acted_on: '2027-01-15', outcome: 'grant' }).success).toBe(false)
    expect(bare.safeParse({ acted_on: '2027-01-15', note: 'Ready' }).success).toBe(true)
  })

  it('records a request with the requester and its status', () => {
    const schema = REVIEW_REQUEST.payloadSchema({
      type: 'review_request',
      clock: 'xx.sr.decision',
    })
    expect(schema.parse(request)).toEqual({ ...request, requester_name: 'Ada Moss' })
    expect(schema.safeParse({ ...request, status: 'granted' }).success).toBe(false)
    expect(schema.safeParse({ ...request, requested_by: 'applicant' }).success).toBe(false)
    expect(schema.safeParse({ ...request, requester_name: '  ' }).success).toBe(false)
    expect(schema.safeParse({ ...request, requestedOn: '2027-02-18' }).success).toBe(false)
  })

  it('names its date field and the ids the runner checks', () => {
    expect(REVIEW_REQUEST.dateKey).toBe('requested_on')
    expect(REVIEW_REQUEST.refs(request)).toEqual({
      documentIds: [DOC_ID],
      hearingIds: [],
      legislativeHearingIds: [],
      noticeSetIds: [],
    })
    expect(HEARING.refs({ hearing_id: HEARING_ID, held_on: '2027-02-01' })).toEqual({
      documentIds: [],
      hearingIds: [HEARING_ID],
      legislativeHearingIds: [],
      noticeSetIds: [],
    })
    const transmittal = TRANSMITTAL.payloadSchema({ type: 'transmittal' })
    expect(
      transmittal.safeParse({ sent_on: '2027-03-22', recipient: 'City Council' }).success,
    ).toBe(true)
    expect(transmittal.safeParse({}).success).toBe(false)
  })

  it('accepts exactly the frozen keys for each record step type', () => {
    const defs: [StepTypeDef, keyof typeof STEP_PAYLOAD_KEYS][] = [
      [STAFF_ACTION, 'staff_action'],
      [COMPLETENESS, 'completeness'],
      [REVIEW_REQUEST, 'review_request'],
      [HEARING, 'hearing'],
      [NOTICE, 'notice'],
      [TRANSMITTAL, 'transmittal'],
      [LETTER, 'letter'],
      [SERVICE, 'service'],
      [PAYMENT, 'payment'],
    ]
    for (const [def, key] of defs)
      expect(payloadKeysOf(def, FULL_PARAMS[key])).toEqual(STEP_PAYLOAD_KEYS[key])
  })

  it('limits service to the declared methods', () => {
    const schema = SERVICE.payloadSchema({ type: 'service', methods: ['hand'] })
    expect(
      schema.safeParse({ served_on: '2027-02-01', method: 'mail', served_party: 'Owner' }).success,
    ).toBe(false)
    expect(
      schema.safeParse({ served_on: '2027-02-01', method: 'hand', served_party: 'Owner' }).success,
    ).toBe(true)
  })

  it('renders fields the form renderer accepts', () => {
    const cases: [StepTypeDef, StepAction][] = [
      [STAFF_ACTION, staffParams],
      [SERVICE, { type: 'service', methods: ['hand', 'mail'] }],
      [PAYMENT, { type: 'payment' }],
      [REVIEW_REQUEST, { type: 'review_request' }],
    ]
    for (const [def, params] of cases)
      for (const field of def.fields(params))
        expect(FormFieldSchema.safeParse(field).success).toBe(true)
    expect(
      STAFF_ACTION.fields({ type: 'staff_action', outcomes: ['grant_by_silence'] })[1],
    ).toMatchObject({
      key: 'outcome',
      type: 'select',
      options: [{ value: 'grant_by_silence', label: 'Grant by silence' }],
    })
  })

  it('names the capability that records each step', () =>
    expect(
      [
        STAFF_ACTION,
        COMPLETENESS,
        REVIEW_REQUEST,
        HEARING,
        NOTICE,
        TRANSMITTAL,
        SERVICE,
        PAYMENT,
      ].map((s) => s.capability),
    ).toEqual([
      'application.manage',
      'board.record',
      'board.record',
      'board.record',
      'application.manage',
      'board.record',
      'enforcement.record_service',
      'payment.collect',
    ]))
})
