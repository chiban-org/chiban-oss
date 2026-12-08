import type { Spec } from '@/features/export/entities'
import * as caseFacts from './caseFacts'
import * as clockEvents from './clockEvents'
import * as clockExtensions from './clockExtensions'
import * as clockStarts from './clockStarts'
import * as feeLines from './feeLines'
import * as fines from './fines'
import * as links from './links'
import * as otherCases from './otherCases'
import * as refunds from './refunds'
import * as ruleReach from './ruleReach'
import * as steps from './steps'
import * as votes from './votes'

export const VOCABULARY_EXPORT_SPECS: Spec[] = [
  ...clockExtensions.EXPORT_SPECS,
  ...clockStarts.EXPORT_SPECS,
  ...clockEvents.EXPORT_SPECS,
  ...refunds.EXPORT_SPECS,
  ...feeLines.EXPORT_SPECS,
  ...fines.EXPORT_SPECS,
  ...otherCases.EXPORT_SPECS,
  ...caseFacts.EXPORT_SPECS,
  ...ruleReach.EXPORT_SPECS,
  ...votes.EXPORT_SPECS,
  ...steps.EXPORT_SPECS,
  ...links.EXPORT_SPECS,
]
