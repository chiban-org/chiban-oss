import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { type agendaItems, hearings } from '@/db/schema'
import { applicationsServedByHearing } from '@/features/hearings/caseOwner'
import { loadPermitData } from '@/features/permits/permitData'
import type { AgendaModelItem } from './agendaPdf'

type ItemRow = typeof agendaItems.$inferSelect

export async function modelItems(
  tx: DbOrTx,
  items: ItemRow[],
  signal: AbortSignal,
): Promise<AgendaModelItem[]> {
  const out: AgendaModelItem[] = []
  for (const item of items) {
    const [hearing] =
      item.hearingId === null
        ? []
        : await tx.select().from(hearings).where(eq(hearings.id, item.hearingId))
    const served = hearing === undefined ? [] : await applicationsServedByHearing(tx, hearing)
    const data = served.length === 1 ? await loadPermitData(tx, served[0] ?? '', signal) : null
    out.push({
      position: item.position,
      kind: item.kind,
      title: item.title,
      description: item.description,
      application:
        data === null
          ? null
          : {
              number: data.application.number,
              applicantName: data.applicantName,
              parcelDisplayId: data.parcelDisplayId,
              siteAddress: data.siteAddress,
            },
    })
  }
  return out
}
