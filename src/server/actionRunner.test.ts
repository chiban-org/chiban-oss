import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/features/auth/actor'
import { err, ok, type Result } from '@/types/result'

const state = vi.hoisted((): { guard: unknown } => ({ guard: null }))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/db/client', () => ({ db: {} }))
vi.mock('@/server/actionGuard', () => ({ guardAction: () => Promise.resolve(state.guard) }))

const { errorCopy, runStaffAction, runStaffValue } = await import('@/server/actionRunner')

const STAFF = { kind: 'staff', userId: 'u-1', roles: ['staff'] } as unknown as Actor
const NEVER = (): never => {
  throw new Error('the action body must not run')
}

function guardResult(result: Result<Actor | null, string>): void {
  state.guard = result
}

beforeEach(() => {
  state.guard = null
})

const COPY: [string, string][] = [
  ['csrf', 'Your session expired. Reload the page and try again.'],
  ['signed_out', 'Sign in to continue.'],
  ['forbidden', 'You do not have permission to do this.'],
  ['invalid_input', 'Check the form fields and try again.'],
  ['check_unsupported', 'This form is checked only when it is sent.'],
]

describe('errorCopy', () => {
  it.each(COPY)('words the %s refusal for the person at the form', (code, copy) => {
    expect(errorCopy(code)).toBe(copy)
  })

  it('falls back to a generic line for a code with no copy', () => {
    expect(errorCopy('no_such_code')).toBe('Something went wrong. Try again.')
  })
})

describe('runStaffAction', () => {
  it.each(
    COPY,
  )('turns a %s guard failure into its copy without running the action', async (code, copy) => {
    guardResult(err(code))
    expect(await runStaffAction(new FormData(), NEVER)).toEqual({ ok: false, error: copy })
  })

  it('answers an unknown guard failure with the fallback line', async () => {
    guardResult(err('no_such_code'))
    expect(await runStaffAction(new FormData(), NEVER)).toEqual({
      ok: false,
      error: 'Something went wrong. Try again.',
    })
  })

  it('refuses a caller with no staff actor as signed out', async () => {
    guardResult(ok(null))
    expect(await runStaffAction(new FormData(), NEVER)).toEqual({
      ok: false,
      error: 'Sign in to continue.',
    })
  })

  it('runs the action for a staff actor and returns its result', async () => {
    guardResult(ok(STAFF))
    expect(
      await runStaffAction(new FormData(), () => Promise.resolve({ ok: true, message: 'Done.' })),
    ).toEqual({
      ok: true,
      message: 'Done.',
    })
  })
})

describe('runStaffValue', () => {
  const fail = (error: string) => ({ ok: false as const, error })

  it.each(COPY)('hands the %s copy to the caller fail builder', async (code, copy) => {
    guardResult(err(code))
    expect(await runStaffValue(new FormData(), fail, NEVER)).toEqual({ ok: false, error: copy })
  })

  it('refuses a caller with no staff actor as signed out', async () => {
    guardResult(ok(null))
    expect(await runStaffValue(new FormData(), fail, NEVER)).toEqual({
      ok: false,
      error: 'Sign in to continue.',
    })
  })
})

describe('the copy for a clock with no due date', () => {
  it('says the clock can only be waived', async () => {
    const { errorCopy } = await import('./actionRunner')
    expect(errorCopy('no_due_date')).toBe('This clock has no fixed date, so it can only be waived.')
  })
})
