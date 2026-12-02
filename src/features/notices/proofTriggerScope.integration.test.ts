import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { noticeItems, noticeProofs, noticeSets } from '@/db/schema'
import { makeTestDb, type TestDb } from '@/test/db'

let handle: TestDb
let setId = ''

beforeEach(async () => {
  handle = await makeTestDb()
  const [set] = await handle.db
    .insert(noticeSets)
    .values({ subjectKind: 'hearing', subjectId: randomUUID(), anchorDate: '2027-04-18' })
    .returning({ id: noticeSets.id })
  setId = set?.id ?? ''
})
afterEach(async () => {
  await handle.drop()
})

async function itemOn(channel: string) {
  const [item] = await handle.db
    .insert(noticeItems)
    .values({
      setId,
      requirementKey: `xx.${channel}`,
      requirementVersion: 1,
      source: 'pack_rule',
      channel,
      dueOn: '2027-04-04',
      countingMethod: 'fixture',
    })
    .returning({ id: noticeItems.id })
  return item?.id ?? ''
}

function proofValues(itemId: string, method: string) {
  return {
    itemId,
    method,
    effectiveOn: '2027-04-04',
    documentId: randomUUID(),
    recordedBy: randomUUID(),
  }
}

async function proofOn(channel: string, method: string) {
  const [proof] = await handle.db
    .insert(noticeProofs)
    .values(proofValues(await itemOn(channel), method))
    .returning({ id: noticeProofs.id })
  return proof?.id ?? ''
}

const ATTESTED = { continuityAttestedOn: '2027-04-18', continuityAttestedBy: randomUUID() }

describe('the continuity columns on notice proofs', () => {
  it('refuses attesting continuity on a certified mail proof', async () => {
    const proofId = await proofOn('certified_mail', 'certified_mail')
    await expect(
      handle.db.update(noticeProofs).set(ATTESTED).where(eq(noticeProofs.id, proofId)),
    ).rejects.toThrow()
  })

  it('refuses inserting a proof with only the attested date or only the attesting user', async () => {
    const itemId = await itemOn('on_property_sign')
    await expect(
      handle.db.insert(noticeProofs).values({
        ...proofValues(itemId, 'sign_posting'),
        continuityAttestedOn: '2027-04-18',
      }),
    ).rejects.toThrow()
    await expect(
      handle.db.insert(noticeProofs).values({
        ...proofValues(itemId, 'sign_posting'),
        continuityAttestedBy: randomUUID(),
      }),
    ).rejects.toThrow()
  })

  it('refuses inserting continuity on a proof that is not a sign posting', async () => {
    const itemId = await itemOn('first_class_mail')
    await expect(
      handle.db
        .insert(noticeProofs)
        .values({ ...proofValues(itemId, 'first_class_mail'), ...ATTESTED }),
    ).rejects.toThrow()
  })

  it('still accepts the one attestation update on a sign posting proof', async () => {
    const proofId = await proofOn('on_property_sign', 'sign_posting')
    await handle.db.update(noticeProofs).set(ATTESTED).where(eq(noticeProofs.id, proofId))
    const [row] = await handle.db.select().from(noticeProofs).where(eq(noticeProofs.id, proofId))
    expect(row?.continuityAttestedOn).toBe('2027-04-18')
  })
})
