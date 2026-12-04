import { beforeAll, describe, expect, it, vi } from 'vitest'
import { backupSchedule, exportTargets } from '@/db/schema'
import { DEMO_REFUSAL } from '@/features/demo/demoCopy'
import { CHECK_PASSED } from '@/server/formInput'
import { actionHarness, describeActionCases, STAFF_REFUSALS } from '@/test/testHarness/actions'

const demo = vi.hoisted(() => ({ on: false }))

vi.mock('@/db/client', () => import('@/test/testHarness/actions/mocks/dbClient'))
vi.mock('next/cache', () => import('@/test/testHarness/actions/mocks/nextCache'))
vi.mock('next/headers', () => import('@/test/testHarness/actions/mocks/nextHeaders'))
vi.mock('next/navigation', () => import('@/test/testHarness/actions/mocks/nextNavigation'))
vi.mock('@/server/getActor', () => import('@/test/testHarness/actions/mocks/getActor'))
vi.mock('@/features/demo/demoMode', async (original) => ({
  ...(await original<typeof import('@/features/demo/demoMode')>()),
  isDemoMode: () => demo.on,
}))

const { saveBackupScheduleAction, backUpNowAction } = await import('./actions')

const h = actionHarness()
let targetId = ''

beforeAll(async () => {
  const [target] = await h.db
    .insert(exportTargets)
    .values({ kind: 'local_fs', name: 'Town server', settings: { root: '/srv/backups' } })
    .returning({ id: exportTargets.id })
  targetId = target?.id ?? ''
})

describeActionCases(h, 'saveBackupScheduleAction', {
  invoke: saveBackupScheduleAction,
  actor: () => h.actorFor('admin'),
  input: () => ({ targetId, frequency: 'weekly', startHour: '2', keepCount: '8' }),
  fields: {},
  capability: 'config.edit',
  refusals: { ...STAFF_REFUSALS, checkOnly: CHECK_PASSED },
  accepted: async (result, { db, written }) => {
    expect(result).toEqual({ ok: true, message: 'Saved.' })
    expect(written).toContain('backup_schedule')
    const [row] = await db.select().from(backupSchedule)
    expect(row).toMatchObject({ targetId, frequency: 'weekly', startHour: 2, keepCount: 8 })
  },
})

describeActionCases(h, 'backUpNowAction', {
  invoke: backUpNowAction,
  actor: () => h.actorFor('admin'),
  input: async () => {
    await h.db
      .insert(backupSchedule)
      .values({ id: 1, targetId })
      .onConflictDoUpdate({ target: backupSchedule.id, set: { targetId, runRequestedAt: null } })
    return {}
  },
  fields: {},
  capability: 'config.edit',
  refusals: { ...STAFF_REFUSALS, checkOnly: CHECK_PASSED },
  accepted: async (result, { db, written }) => {
    expect(result).toEqual({
      ok: true,
      message: 'Requested. The backup starts within a minute or two.',
    })
    expect(written).toEqual(['backup_schedule'])
    const [row] = await db.select().from(backupSchedule)
    expect(row?.runRequestedAt).not.toBeNull()
  },
})

describe('backup actions in the demo', () => {
  it('lock both actions and write nothing', async () => {
    demo.on = true
    h.signIn(await h.actorFor('admin'))
    const { value, written } = await h.recordWrites(async () => [
      await saveBackupScheduleAction(
        h.form({ targetId, frequency: 'daily', startHour: '1', keepCount: '5' }),
      ),
      await backUpNowAction(h.form({})),
    ])
    demo.on = false
    expect(value).toEqual([
      { ok: false, error: DEMO_REFUSAL },
      { ok: false, error: DEMO_REFUSAL },
    ])
    expect(written).toEqual([])
  })
})
