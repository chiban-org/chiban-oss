import { redateOpenCitationResponses } from '@/features/citations/closureRedate'
import type { DueMove } from './movedWith'

export async function moveCitationResponseDues({ tx, calendar, signal, record }: DueMove) {
  for (const row of await redateOpenCitationResponses(tx, calendar, signal)) {
    await record('citations', row.id, row.before, row.after)
  }
}
