import '@/test/panelForm'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppError, ErrorIds } from '@/constants/errorIds'
import { applications } from '@/db/schema'
import { applyLifecycleTransition } from '@/features/lifecycle/versions/applyLifecycleTransition'
import { setActivePackForTest } from '@/features/packs/registry'
import type { AppLifecycleWorld } from '@/test/appLifecycleWorld'
import { SYSTEM_ACTOR } from '@/test/applicationMoveWorld'
import { makeTestDb, type TestDb } from '@/test/db'
import {
  appealCasesOf,
  issuanceSteps,
  issuedPermitOn,
  setupIssuanceWorld,
} from '@/test/issuanceAppealWorld'
import { XX_ISSUANCE_HOLD } from '@/test/packs/xx/issuanceAppealHold'
import { XX_PERMIT_KEY } from '@/test/packs/xx/permitLifecycle'
import { XX_RENAMED_ISSUE } from '@/test/packs/xx/renamedIssue'

const signal = new AbortController().signal
let handle: TestDb
let world: AppLifecycleWorld
let permit: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupIssuanceWorld(handle.db, XX_ISSUANCE_HOLD)
  permit = await issuedPermitOn(handle.db, world)
  setActivePackForTest(XX_RENAMED_ISSUE)
  const applied = await applyLifecycleTransition(
    handle.db,
    SYSTEM_ACTOR,
    { id: `${XX_PERMIT_KEY}:1-2`, lifecycleKey: XX_PERMIT_KEY, fromVersion: 1, toVersion: 2 },
    signal,
  )
  if (!applied.ok) throw new AppError(ErrorIds.DB_INVARIANT, JSON.stringify(applied.error))
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

describe('an issuance appeal on a permit migrated to a version that renames its issuing move', () => {
  it('still files the appeal against the issue move recorded under the old version', async () => {
    const [row] = await handle.db
      .select({ version: applications.lifecycleVersion })
      .from(applications)
      .where(eq(applications.id, permit))
    expect(row?.version).toBe(2)
    const filed = await issuanceSteps(handle.db, world).recordAppealForm(permit, '2027-03-10')
    expect(filed).toMatchObject({ ok: true })
    expect((await appealCasesOf(handle.db, permit)).map((a) => a.lifecycleKey)).toEqual([
      'xx.board_appeal',
    ])
  })
})
