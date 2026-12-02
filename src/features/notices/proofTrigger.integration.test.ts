import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { noticeItems, noticeProofs, noticeSets } from '@/db/schema'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb
let proofId = ''

beforeEach(async () => {
  handle = await makeTestDb()
  const [set] = await handle.db
    .insert(noticeSets)
    .values({ subjectKind: 'hearing', subjectId: randomUUID(), anchorDate: '2027-04-18' })
    .returning({ id: noticeSets.id })
  const [item] = await handle.db
    .insert(noticeItems)
    .values({
      setId: set?.id ?? '',
      requirementKey: 'xx.sign',
      requirementVersion: 1,
      source: 'pack_rule',
      channel: 'on_property_sign',
      dueOn: '2027-04-04',
      countingMethod: 'fixture',
    })
    .returning({ id: noticeItems.id })
  const [proof] = await handle.db
    .insert(noticeProofs)
    .values({
      itemId: item?.id ?? '',
      method: 'sign_posting',
      effectiveOn: '2027-04-04',
      documentId: randomUUID(),
      recordedBy: randomUUID(),
    })
    .returning({ id: noticeProofs.id })
  proofId = proof?.id ?? ''
})
afterEach(async () => {
  await handle.drop()
})

function update(values: Partial<typeof noticeProofs.$inferInsert>) {
  return handle.db.update(noticeProofs).set(values).where(eq(noticeProofs.id, proofId))
}

const ATTESTED = { continuityAttestedOn: '2027-04-18', continuityAttestedBy: randomUUID() }

describe('the notice proof update trigger', () => {
  it('accepts setting both continuity columns on a proof that has neither', async () => {
    await update(ATTESTED)
    const [row] = await handle.db.select().from(noticeProofs).where(eq(noticeProofs.id, proofId))
    expect(row?.continuityAttestedOn).toBe('2027-04-18')
  })

  it('refuses a second attestation update on an attested proof', async () => {
    await update(ATTESTED)
    await expect(
      update({ continuityAttestedOn: '2027-04-19', continuityAttestedBy: randomUUID() }),
    ).rejects.toThrow()
  })

  it('refuses setting the continuity columns together with another column', async () => {
    await expect(update({ ...ATTESTED, effectiveOn: '2027-04-05' })).rejects.toThrow()
  })

  it('refuses setting only one of the two continuity columns', async () => {
    await expect(update({ continuityAttestedOn: '2027-04-18' })).rejects.toThrow()
    await expect(update({ continuityAttestedBy: randomUUID() })).rejects.toThrow()
  })

  it('refuses a delete', async () => {
    await expect(
      handle.db.delete(noticeProofs).where(eq(noticeProofs.id, proofId)),
    ).rejects.toThrow()
  })
})
