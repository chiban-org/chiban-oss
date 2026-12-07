import { describe, expect, it } from 'vitest'
import { STEP_PARAMS, type StepAction } from './params'
import { STAFF_ACTION } from './staffSteps'

const BOARD_FIELD = {
  key: 'final_review_board',
  label: 'Board that gave the final approval',
  type: 'select' as const,
  required: true,
  options: [
    { value: 'land_board', label: 'Land board' },
    { value: 'review_panel', label: 'Review panel' },
  ],
}

const params: StepAction = { type: 'staff_action', extraFields: [BOARD_FIELD] }

describe('a staff action with declared fields', () => {
  it('accepts declared fields in its params', () =>
    expect(STEP_PARAMS.staff_action.safeParse(params).success).toBe(true))

  it('records a declared field in its payload', () =>
    expect(
      STAFF_ACTION.payloadSchema(params).parse({
        acted_on: '2027-05-12',
        final_review_board: 'land_board',
      }),
    ).toEqual({ acted_on: '2027-05-12', final_review_board: 'land_board' }))

  it('refuses a value the field does not offer and a missing required field', () => {
    const schema = STAFF_ACTION.payloadSchema(params)
    expect(schema.safeParse({ acted_on: '2027-05-12', final_review_board: 'x' }).success).toBe(
      false,
    )
    expect(schema.safeParse({ acted_on: '2027-05-12' }).success).toBe(false)
  })

  it('shows the declared field on the form', () =>
    expect(STAFF_ACTION.fields(params).map((f) => f.key)).toEqual([
      'acted_on',
      'note',
      'final_review_board',
    ]))
})
