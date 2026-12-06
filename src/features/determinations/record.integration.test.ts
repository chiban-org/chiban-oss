import { ME_PACK } from '@packs/me'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applications, auditLog } from '@/db/schema'
import { hasOpenRegeneration } from '@/features/abutters/staleList'
import { activityPhrase } from '@/features/applications/activityPhrase'
import { answerFor, answersFor } from '@/features/determinations/answers'
import {
  type RecordDeterminationInput,
  recordDetermination,
} from '@/features/determinations/record'
import { setActivePackForTest } from '@/features/packs/registry'
import {
  type BoardWorld,
  publishRegionalContacts,
  setupBoardWorld,
  submitBoardApplication,
} from '@/test/boardFixtures'
import { makeTestDb, type TestDb } from '@/test/db'
import { publishSubdivisionType, SUBDIVISION_TYPE } from '@/test/maineSubdivisionFixtures'
import { issueListWithRecipients, recipient } from '@/test/noticeFixtures'
import { categoryOfStateKey } from '@/test/stateKeyCategory'
import { err } from '@/types/result'

const signal = new AbortController().signal
const NOW = new Date('2027-03-24T16:00:00Z')
let handle: TestDb
let world: BoardWorld
let appId: string

beforeEach(async () => {
  handle = await makeTestDb()
  world = await setupBoardWorld(handle.db)
  appId = await submitBoardApplication(handle.db, world, world.pbTypeKey, '2027-03-24')
  await publishRegionalContacts(handle.db, world)
})
afterEach(async () => {
  setActivePackForTest(null)
  await handle.drop()
})

const des = (applicationId: string, answer: string, reason = ''): RecordDeterminationInput => ({
  applicationId,
  key: 'nh.des_proximity',
  answer,
  reason,
  supplierKey: null,
})

async function auditRowsFor(applicationId: string, action: string) {
  return await handle.db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entityId, applicationId), eq(auditLog.action, action)))
}

describe('recordDetermination', () => {
  it('requires a reason when the DES answer does not apply', async () => {
    expect(
      await recordDetermination(
        handle.db,
        world.staff,
        des(appId, 'not_applicable', 'short'),
        signal,
      ),
    ).toEqual(err('reason_required'))
  })

  it('records a DES answer with the map suggestion, opens a list regeneration and keeps the activity wording', async () => {
    await issueListWithRecipients(handle.db, world, appId, [recipient(1)])
    expect(
      (await recordDetermination(handle.db, world.staff, des(appId, 'within_500ft'), signal, NOW))
        .ok,
    ).toBe(true)
    expect(await answerFor(handle.db, appId, 'nh.des_proximity')).toMatchObject({
      answer: 'within_500ft',
      suggested: { state: 'unknown' },
      reason: '',
      determinedOn: '2027-03-24',
      determinedBy: world.staff.userId,
    })
    expect(await hasOpenRegeneration(handle.db, appId)).toBe(true)
    const [audit] = await auditRowsFor(appId, 'determination.record')
    expect(audit?.after).toEqual({
      key: 'nh.des_proximity',
      answer: 'within_500ft',
      reason: '',
      supplierKey: null,
    })
    expect(activityPhrase(audit?.action ?? '', audit?.after)).toBe(
      'Recorded the NH DES determination',
    )
  })

  it('leaves the regional impact answer to its own workflow', async () => {
    expect(
      await recordDetermination(
        handle.db,
        world.staff,
        { ...des(appId, 'yes'), key: 'nh.regional_impact' },
        signal,
      ),
    ).toEqual(err('workflow_owned'))
    expect(await answersFor(handle.db, appId)).toHaveLength(0)
  })

  it('refuses a determination the application classification never reads', async () => {
    const variance = await submitBoardApplication(handle.db, world, world.zbaTypeKey, '2027-03-24')
    await issueListWithRecipients(handle.db, world, variance, [recipient(1)])
    expect(
      await recordDetermination(handle.db, world.staff, des(variance, 'within_500ft'), signal),
    ).toEqual(err('not_applicable_to_application'))
    expect(await answersFor(handle.db, variance)).toHaveLength(0)
    expect(await hasOpenRegeneration(handle.db, variance)).toBe(false)
    expect(await auditRowsFor(variance, 'determination.record')).toHaveLength(0)
  })

  it('refuses a key the pack does not declare', async () => {
    expect(
      await recordDetermination(
        handle.db,
        world.staff,
        { ...des(appId, 'yes'), key: 'nh.nowhere' },
        signal,
      ),
    ).toEqual(err('unknown_determination'))
  })

  it('refuses the applicant, who cannot manage abutter lists', async () => {
    expect(
      await recordDetermination(handle.db, world.applicant, des(appId, 'within_500ft'), signal),
    ).toEqual(err('forbidden'))
  })

  it('refuses an unknown application', async () => {
    expect(
      await recordDetermination(
        handle.db,
        world.staff,
        des('00000000-0000-4000-8000-000000000001', 'within_500ft'),
        signal,
      ),
    ).toEqual(err('not_found'))
  })

  it('refuses a closed application', async () => {
    await handle.db
      .update(applications)
      .set({ state: 'withdrawn', stateCategory: categoryOfStateKey('withdrawn') })
      .where(eq(applications.id, appId))
    expect(
      await recordDetermination(handle.db, world.staff, des(appId, 'within_500ft'), signal),
    ).toEqual(err('application_closed'))
  })

  it('refuses an answer the determination does not declare', async () => {
    expect(await recordDetermination(handle.db, world.staff, des(appId, 'maybe'), signal)).toEqual(
      err('unknown_answer'),
    )
  })

  it('recording again replaces the answer', async () => {
    await recordDetermination(handle.db, world.staff, des(appId, 'within_500ft'), signal, NOW)
    const later = new Date('2027-03-25T16:00:00Z')
    expect(
      (
        await recordDetermination(
          handle.db,
          world.staff,
          des(appId, 'not_within', 'Surveyed on site, beyond 500 feet.'),
          signal,
          later,
        )
      ).ok,
    ).toBe(true)
    expect(await answersFor(handle.db, appId)).toHaveLength(1)
    expect(await answerFor(handle.db, appId, 'nh.des_proximity')).toMatchObject({
      answer: 'not_within',
      reason: 'Surveyed on site, beyond 500 feet.',
      determinedOn: '2027-03-25',
    })
    expect(await auditRowsFor(appId, 'determination.record')).toHaveLength(2)
  })
})

describe('recordDetermination under the Maine pack', () => {
  const water = (answer: string, supplierKey: string | null): RecordDeterminationInput => ({
    applicationId: appId,
    key: 'me.source_water',
    answer,
    reason: '',
    supplierKey,
  })

  beforeEach(async () => {
    setActivePackForTest(ME_PACK)
    await publishSubdivisionType(handle.db, world)
    appId = await submitBoardApplication(handle.db, world, SUBDIVISION_TYPE, '2027-03-24')
  })

  it('requires a known water supplier for a within answer', async () => {
    expect(
      await recordDetermination(handle.db, world.staff, water('within', null), signal),
    ).toEqual(err('supplier_required'))
    expect(
      await recordDetermination(handle.db, world.staff, water('within', 'birch_springs'), signal),
    ).toEqual(err('unknown_supplier'))
    expect(await answersFor(handle.db, appId)).toHaveLength(0)
    expect(
      (
        await recordDetermination(
          handle.db,
          world.staff,
          water('within', 'fernhollow_water'),
          signal,
          NOW,
        )
      ).ok,
    ).toBe(true)
    expect(await answerFor(handle.db, appId, 'me.source_water')).toMatchObject({
      answer: 'within',
      supplierKey: 'fernhollow_water',
      reason: null,
      suggested: null,
      determinedOn: '2027-03-24',
    })
  })

  it('drops a supplier named with a not within answer', async () => {
    await recordDetermination(
      handle.db,
      world.staff,
      water('not_within', 'fernhollow_water'),
      signal,
      NOW,
    )
    expect(await answerFor(handle.db, appId, 'me.source_water')).toMatchObject({
      answer: 'not_within',
      supplierKey: null,
    })
  })

  it('refuses a reviewer without abutter rights', async () => {
    expect(
      await recordDetermination(handle.db, world.reviewer, water('not_within', null), signal),
    ).toEqual(err('forbidden'))
  })

  it('phrases the audit row with the pack wording', async () => {
    await recordDetermination(handle.db, world.staff, water('not_within', null), signal, NOW)
    const [audit] = await auditRowsFor(appId, 'determination.record')
    expect(activityPhrase(audit?.action ?? '', audit?.after)).toBe(
      'Recorded the source water protection area determination',
    )
  })

  it('still reads an old source water audit row as a changed record', () => {
    expect(
      activityPhrase('board.source_water_determination.record', {
        determination: 'within',
        supplierKey: 'fernhollow_water',
      }),
    ).toBe('Changed the record')
  })
})
