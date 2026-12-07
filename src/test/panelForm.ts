import { vi } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { loadCasePanel } from '@/features/lifecycle/panel/casePanelView'
import type { ActionResult } from '@/server/actionRunner'

interface MockState {
  db: unknown
  actor: unknown
}

const state = vi.hoisted((): MockState => ({ db: null, actor: null }))

vi.mock('@/db/client', () => ({
  get db() {
    return state.db
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: () =>
    Promise.resolve({
      get: (name: string) => (name === 'chiban_csrf' ? { value: 'tok' } : undefined),
    }),
  headers: () =>
    Promise.resolve(
      new Headers({
        origin: 'https://alderpond.example',
        host: 'alderpond.example',
        'sec-fetch-site': 'same-origin',
      }),
    ),
}))
vi.mock('@/server/getActor', () => ({ getActor: () => Promise.resolve(state.actor) }))

const signal = new AbortController().signal

export async function submitPanelForm(
  db: Db,
  actor: Actor,
  ref: CaseRef,
  transitionKey: string,
  entries: Record<string, string>,
  now: Date,
  options: { decidedBy?: string } = {},
): Promise<ActionResult> {
  const { initialMoveValues } = await import('@/components/lifecycle/moveFormData')
  const panel = await loadCasePanel(db, ref, actor, signal, now)
  const move = panel?.moves.find((m) => m.transitionKey === transitionKey)
  if (panel === null || move === undefined) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the panel offers no move ${transitionKey}`)
  }
  const keys = move.fields.map((f) => f.key)
  const stray = Object.keys(entries).filter((k) => !keys.includes(k))
  if (stray.length > 0) {
    throw new AppError(ErrorIds.DB_INVARIANT, `the form has no field ${stray.join(', ')}`)
  }
  const values: Record<string, unknown> = {
    ...Object.fromEntries(keys.map((k) => [k, ''])),
    ...initialMoveValues(move),
    ...entries,
  }
  return await postMoveForm(db, actor, {
    ref,
    transitionKey,
    rowVersion: panel.rowVersion,
    values,
    now,
    ...options,
  })
}

async function moveActionFor(ref: CaseRef): Promise<(data: FormData) => Promise<ActionResult>> {
  if (ref.kind === 'application') {
    const { recordMoveAction } = await import(
      '@/app/(staff)/staff/applications/[applicationId]/caseMoveActions'
    )
    return recordMoveAction
  }
  const { recordCaseMoveAction } = await import('@/app/(staff)/staff/cases/caseMoveActions')
  return recordCaseMoveAction
}

export async function postMoveForm(
  db: Db,
  actor: Actor,
  form: {
    ref: CaseRef
    transitionKey: string
    rowVersion: number
    values: Record<string, unknown>
    now: Date
    decidedBy?: string
  },
): Promise<ActionResult> {
  const { ref, transitionKey, values, now } = form
  const action = await moveActionFor(ref)
  const data = new FormData()
  data.set('csrf_token', 'tok')
  if (ref.kind === 'application') {
    data.set('applicationId', ref.id)
  } else {
    data.set('caseKind', ref.kind)
    data.set('caseId', ref.id)
  }
  data.set('transitionKey', transitionKey)
  data.set('expectedRowVersion', String(form.rowVersion))
  data.set('values', JSON.stringify(values))
  if (form.decidedBy !== undefined) data.set('decidedBy', form.decidedBy)
  state.db = db
  state.actor = actor
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  try {
    return await action(data)
  } finally {
    vi.useRealTimers()
  }
}

export async function postAction(
  db: Db,
  actor: Actor,
  action: (formData: FormData) => Promise<ActionResult>,
  entries: Record<string, string>,
  now: Date,
): Promise<ActionResult> {
  const data = new FormData()
  data.set('csrf_token', 'tok')
  for (const [key, value] of Object.entries(entries)) data.set(key, value)
  state.db = db
  state.actor = actor
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(now)
  try {
    return await action(data)
  } finally {
    vi.useRealTimers()
  }
}
