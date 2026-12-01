import type { Db } from '@/db/client'
import { recordEnforcementAppeal, resolveEnforcementAppeal } from '@/features/enforcement/appeals'
import { completeService, issuedOrder } from '@/test/enforcementFixtures'
import { atSuiteTime } from '@/test/packSuite/clock'
import {
  detailOn,
  enforcementWorldOf,
  exposureRows,
  must,
  planOf,
  planRows,
  queueAsk,
} from '@/test/packSuite/enforcement'
import type { EnforcementAppealCase } from '@/test/packSuite/enforcementAppealCases'
import { type PinSection, renderPin } from '@/test/packSuite/pins'
import type { SuiteWorld } from '@/test/packSuite/world'
import type { CivilDate } from '@/types/civilDate'

const signal = new AbortController().signal

async function planOn(
  db: Db,
  world: SuiteWorld,
  caseId: string,
  today: CivilDate,
): Promise<PinSection> {
  const detail = await detailOn(db, world.staff, caseId, today)
  return {
    title: `Plan on ${today}`,
    rows: [
      ['Banner', detail.banner ?? 'none'],
      ...planRows(planOf(detail)),
      ...exposureRows(detail),
      ['Queue', ...(await queueAsk(db, world.staff, caseId, today))],
    ],
    ordered: true,
  }
}

export async function enforcementAppealPin(
  db: Db,
  world: SuiteWorld,
  c: EnforcementAppealCase,
): Promise<string> {
  atSuiteTime(c.serviceCompletedOn)
  const enforcement = await enforcementWorldOf(db, world)
  const order = await issuedOrder(db, world.store, enforcement, { provisionKind: c.provisionKind })
  await completeService(db, world.store, enforcement, order, c.serviceCompletedOn)
  const sections: PinSection[] = []
  const filed = must(
    await recordEnforcementAppeal(
      db,
      world.staff,
      {
        caseId: order.caseId,
        targetKind: 'order',
        targetId: order.orderId,
        filedOn: c.filedOn,
        appellantName: c.appellantName,
      },
      signal,
      atSuiteTime(c.filedOn),
    ),
    'appeal filed',
  )
  for (const date of c.planDates) {
    if (date === c.resolvedOn) {
      must(
        await resolveEnforcementAppeal(
          db,
          world.staff,
          { appealId: filed.appealId, resolvedOn: c.resolvedOn, outcome: c.outcome },
          signal,
          atSuiteTime(c.resolvedOn),
        ),
        'appeal resolved',
      )
    }
    atSuiteTime(date)
    sections.push(await planOn(db, world, order.caseId, date))
  }
  return renderPin(sections)
}
