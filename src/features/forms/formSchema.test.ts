import { describe, expect, it } from 'vitest'
import { FormBodySchema, questionsOf } from '@/features/forms/formSchema'

const base = { key: 'f', label: 'F' }

function firstIssue(body: unknown) {
  const parsed = FormBodySchema.safeParse(body)
  if (parsed.success) return null
  const issue = parsed.error.issues[0]
  return { path: issue?.path, message: issue?.message }
}

describe('form schema', () => {
  it('condition referencing a later field fails form publish', () => {
    const body = {
      ...base,
      fields: [
        {
          key: 'a',
          label: 'A',
          type: 'text',
          required: false,
          showIf: { field: 'b', op: 'is_true' },
        },
        { key: 'b', label: 'B', type: 'checkbox', required: false },
      ],
    }
    expect(firstIssue(body)).toEqual({
      path: ['fields', 0, 'showIf'],
      message: 'condition references b, which is not an earlier field',
    })
  })

  it('duplicate field keys are rejected', () => {
    const body = {
      ...base,
      fields: [
        { key: 'a', label: 'A', type: 'text', required: false },
        { key: 'a', label: 'A2', type: 'text', required: false },
      ],
    }
    expect(firstIssue(body)).toEqual({ path: ['fields', 1, 'key'], message: 'duplicate key' })
  })

  it('select without options is rejected', () => {
    const body = { ...base, fields: [{ key: 'a', label: 'A', type: 'select', required: false }] }
    expect(firstIssue(body)).toEqual({
      path: ['fields', 0, 'options'],
      message: 'options required',
    })
  })

  it('a condition on an earlier field is accepted', () => {
    const body = {
      ...base,
      fields: [
        { key: 'b', label: 'B', type: 'checkbox', required: false },
        {
          key: 'a',
          label: 'A',
          type: 'text',
          required: false,
          showIf: { all: [{ field: 'b', op: 'is_true' }] },
        },
      ],
    }
    expect(FormBodySchema.safeParse(body).success).toBe(true)
  })

  it('a section entry with a title and description is accepted', () => {
    const body = {
      ...base,
      fields: [
        {
          key: 'about',
          label: 'About the work',
          help: 'Tell us',
          type: 'section',
          required: false,
        },
        { key: 'a', label: 'A', type: 'text', required: false },
      ],
    }
    expect(FormBodySchema.safeParse(body).success).toBe(true)
  })

  it.each([
    ['be required', { required: true }, 'a section cannot be required'],
    ['carry a fact', { required: false, fact: 'classification' }, 'a section cannot have fact'],
    [
      'carry choices',
      { required: false, options: [{ value: 'x', label: 'X' }] },
      'a section cannot have options',
    ],
    [
      'have conditions',
      { required: false, showIf: { field: 'a', op: 'is_true' } },
      'a section cannot have showIf',
    ],
  ])('a section cannot %s', (_name, extra, message) => {
    const body = {
      ...base,
      fields: [
        { key: 'a', label: 'A', type: 'checkbox', required: false },
        { key: 's', label: 'S', type: 'section', ...extra },
      ],
    }
    expect(firstIssue(body)).toEqual({ path: ['fields', 1, 'type'], message })
  })

  it('a condition cannot point at a section', () => {
    const body = {
      ...base,
      fields: [
        { key: 's', label: 'S', type: 'section', required: false },
        {
          key: 'a',
          label: 'A',
          type: 'text',
          required: false,
          showIf: { field: 's', op: 'is_true' },
        },
      ],
    }
    expect(firstIssue(body)).toEqual({
      path: ['fields', 1, 'showIf'],
      message: 'condition references s, which is not an earlier field',
    })
  })

  it('questionsOf leaves out sections and keeps question order', () => {
    const fields = [
      { key: 's', label: 'S', type: 'section' as const, required: false },
      { key: 'a', label: 'A', type: 'text' as const, required: false },
      { key: 'b', label: 'B', type: 'checkbox' as const, required: false },
    ]
    expect(questionsOf(fields).map((f) => f.key)).toEqual(['a', 'b'])
  })
})
