import { eq } from 'drizzle-orm'
import { AppError, ErrorIds } from '@/constants/errorIds'
import type { Db } from '@/db/client'
import { orderServiceEvents, orderServiceRecipients } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import { listRecipient, recordRoleCheck } from '@/features/enforcement/service'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { uploadProof } from '@/test/enforcementServiceFixtures'
import type { OrderWorld } from '@/test/orderFixtures'

const signal = new AbortController().signal

function must<T>(result: { ok: true; value: T } | { ok: false; error: unknown }, what: string): T {
  if (!result.ok) {
    throw new AppError(ErrorIds.DB_INVARIANT, `${what} failed: ${JSON.stringify(result.error)}`)
  }
  return result.value
}

export async function listTwoRecipients(
  world: OrderWorld,
  order: CaseRef,
  day: string,
): Promise<[string, string]> {
  const listed = async (role: 'record_owner' | 'occupying_tenant', name: string) =>
    must(
      await listRecipient(
        world.db,
        world.officer,
        { orderId: order.id, role, name, address: '14 Birch Lane', source: 'Town records' },
        signal,
      ),
      role,
    ).recipientId
  const owner = await listed('record_owner', 'Pat Owner')
  const tenant = await listed('occupying_tenant', 'Lee Tenant')
  for (const role of ['owner_agent', 'person_in_control', 'mortgagee_of_record'] as const) {
    must(
      await recordRoleCheck(
        world.db,
        world.officer,
        {
          orderId: order.id,
          role,
          outcome: 'none_exist',
          basis: 'Registry search',
          checkedOn: day,
        },
        signal,
      ),
      role,
    )
  }
  must(
    await recordRoleCheck(
      world.db,
      world.officer,
      {
        orderId: order.id,
        role: 'occupying_tenant',
        outcome: 'recipients_listed',
        basis: 'Tenant on the lease',
        checkedOn: day,
      },
      signal,
    ),
    'tenant',
  )
  must(
    await recordRoleCheck(
      world.db,
      world.officer,
      {
        orderId: order.id,
        role: 'taxpayer',
        outcome: 'same_as_owner',
        basis: 'Tax bill goes to the owner',
        checkedOn: day,
      },
      signal,
    ),
    'taxpayer',
  )
  return [owner, tenant]
}

export async function serviceForm(
  world: OrderWorld,
  served: { caseRef: CaseRef; order: CaseRef; recipientId: string },
  servedOn: string,
): Promise<Record<string, string>> {
  const { caseRef, order, recipientId } = served
  return {
    orderId: order.id,
    recipientId,
    method: 'in_hand',
    servedOn,
    serverName: 'Sheriff Dale',
    serverRole: 'sheriff',
    proofDocumentId: await uploadProof(world.db, world.store, world.officer, caseRef.id),
  }
}

export async function recipientsOf(db: Db, order: CaseRef) {
  return await db
    .select()
    .from(orderServiceRecipients)
    .where(eq(orderServiceRecipients.orderId, order.id))
    .orderBy(orderServiceRecipients.name)
}

export async function serviceEventRows(db: Db, order: CaseRef) {
  return await db.select().from(orderServiceEvents).where(eq(orderServiceEvents.orderId, order.id))
}
