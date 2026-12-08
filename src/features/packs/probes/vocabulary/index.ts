import type { FieldProbe } from '../probe'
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

const MODULES = [
  clockExtensions,
  clockStarts,
  clockEvents,
  refunds,
  feeLines,
  fines,
  otherCases,
  caseFacts,
  ruleReach,
  votes,
  steps,
  links,
]

export function vocabularyProbes(): Record<string, FieldProbe> {
  return Object.assign({}, ...MODULES.map((mod) => mod.probes())) as Record<string, FieldProbe>
}

export const VOCABULARY_KIND_SCHEMAS = {
  ...clockExtensions.KIND_SCHEMAS,
  ...clockStarts.KIND_SCHEMAS,
  ...clockEvents.KIND_SCHEMAS,
  ...refunds.KIND_SCHEMAS,
  ...feeLines.KIND_SCHEMAS,
  ...fines.KIND_SCHEMAS,
  ...otherCases.KIND_SCHEMAS,
  ...caseFacts.KIND_SCHEMAS,
  ...ruleReach.KIND_SCHEMAS,
  ...votes.KIND_SCHEMAS,
  ...steps.KIND_SCHEMAS,
  ...links.KIND_SCHEMAS,
}

export const VOCABULARY_FIELDS_WITHOUT_CONSUMER: readonly string[] = MODULES.flatMap(
  (mod) => mod.FIELDS_WITHOUT_CONSUMER,
)

export const VOCABULARY_FIELDS_WITHOUT_A_SYNCHRONOUS_READER: readonly string[] = MODULES.flatMap(
  (mod) => mod.FIELDS_WITHOUT_A_SYNCHRONOUS_READER,
)
