import type { sql } from 'drizzle-orm'
import { EXPORT_TOP_UPS as caseFacts } from './caseFactsExportTopUps'
import { EXPORT_TOP_UPS as clockEvents } from './clockEventsExportTopUps'
import { EXPORT_TOP_UPS as clockExtensions } from './clockExtensionsExportTopUps'
import { EXPORT_TOP_UPS as clockStarts } from './clockStartsExportTopUps'
import { EXPORT_TOP_UPS as feeLines } from './feeLinesExportTopUps'
import { EXPORT_TOP_UPS as fines } from './finesExportTopUps'
import { EXPORT_TOP_UPS as links } from './linksExportTopUps'
import { EXPORT_TOP_UPS as otherCases } from './otherCasesExportTopUps'
import { EXPORT_TOP_UPS as refunds } from './refundsExportTopUps'
import { EXPORT_TOP_UPS as ruleReach } from './ruleReachExportTopUps'
import { EXPORT_TOP_UPS as steps } from './stepsExportTopUps'
import { EXPORT_TOP_UPS as votes } from './votesExportTopUps'

export interface ExportTopUp {
  table: string
  statement: ReturnType<typeof sql>
}

export const VOCABULARY_TOP_UPS: ExportTopUp[] = [
  ...clockExtensions,
  ...clockStarts,
  ...clockEvents,
  ...refunds,
  ...feeLines,
  ...fines,
  ...otherCases,
  ...caseFacts,
  ...ruleReach,
  ...votes,
  ...steps,
  ...links,
]
