import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { RecordsRequestsSection } from '@/components/portal/RecordsRequestsSection'
import { CAPABILITIES } from '@/constants/capabilities'
import { recipientRoleLabel } from '@/features/abutters/recipientRoleLabels'
import { RECIPIENT_ROLES } from '@/features/abutters/roles'
import * as appealWords from '@/features/appeals/appealWords'
import { stateLabel } from '@/features/applications/stateLabel'
import { CORE_STATES } from '@/features/applications/states'
import * as certificationWords from '@/features/boards/certificationWords'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { demoPersonas } from '@/features/demo/personas'
import { withPackForTest } from '@/features/packs/registry'
import { BOARD_KINDS, type StatePack } from '@/features/packs/schema'
import {
  acknowledgementEnabled,
  boardAbbrev,
  boardLabel,
  boardShort,
  governingBody,
  packVocabulary,
  recordsLaw,
  recordsRequest,
  rehearingWords,
} from '@/features/packs/vocabulary'
import type { PortalRecordsRequest } from '@/features/portal/recordsRequests'
import { exemptionChoices } from '@/features/rtk/exemptions'
import {
  logRequestTitle,
  receivedThanks,
  redactPurposeOptions,
  releaseHintForRequest,
  releaseHintWithoutRequest,
  requestsNoPermissionAction,
  requestsTitle,
} from '@/features/rtk/requestCopy'
import {
  dueThisWeekLabel,
  openRecordsLabel,
  overdueRequestsLabel,
} from '@/features/staffHome/recordsHome'
import { renderPin } from '@/test/packSuite/pins'
import type { CivilDate } from '@/types/civilDate'

const ONE_REQUEST: PortalRecordsRequest = {
  number: 'R-0001',
  receivedOn: '2027-03-01' as CivilDate,
  status: 'Open',
  due: { label: 'Response due', on: '2027-03-08' as CivilDate },
  endedOn: null,
}

const APPEAL_WORDS = [
  'officialsOrAnother',
  'officialsOr',
  'appealToBoard',
  'boardDecision',
  'appealStepHint',
  'appealResultLabel',
  'linkedPlanningDecisionLabel',
  'recordDecisionDescription',
  'appealsLead',
  'appealPointer',
  'motionForRehearing',
  'rehearingDecision',
  'rehearingGrantedLabel',
  'appealStepResultLabel',
] as const

const CERTIFICATION_OUTCOMES = ['pending', 'certified', 'refused'] as const

function headingOf(html: string): string {
  const heading = /<h2[^>]*>(.*?)<\/h2>/.exec(html)
  return (heading?.[1] ?? '').replace(/<[^>]+>/g, '')
}

function recordsCustodianSummary(): string {
  return demoPersonas().find((p) => p.email.startsWith('records@'))?.summary ?? 'none'
}

function packWords(): string[][] {
  const vocabulary = packVocabulary()
  const rehearing = rehearingWords()
  return [
    ['records law', recordsLaw()],
    ['records request', recordsRequest()],
    ['governing body', governingBody()],
    ['rehearing noun', rehearing.noun],
    ['rehearing capitalised', rehearing.capitalised],
    ['acknowledgement', acknowledgementEnabled() ? 'yes' : 'no'],
    ...BOARD_KINDS.map((kind) => [
      `board ${kind}`,
      vocabulary.boardLabel[kind],
      boardShort(kind),
      boardAbbrev(kind),
      boardLabel(kind),
    ]),
  ]
}

function recordsCopy(): string[][] {
  return [
    ['rtk.manage capability', CAPABILITIES['rtk.manage']],
    ['records custodian persona', recordsCustodianSummary()],
    ['overdue 1', overdueRequestsLabel(1)],
    ['overdue 2', overdueRequestsLabel(2)],
    ['due this week 1', dueThisWeekLabel(1)],
    ['due this week 2', dueThisWeekLabel(2)],
    ['open records', openRecordsLabel()],
    ['requests title', requestsTitle()],
    ['no permission action', requestsNoPermissionAction()],
    ['received thanks', receivedThanks()],
    ['log request title', logRequestTitle()],
    ...redactPurposeOptions().map(([key, label]) => ['redact purpose', key, label]),
    ['release hint without request', releaseHintWithoutRequest()],
    ['release hint for request', releaseHintForRequest()],
    [
      'portal section heading',
      headingOf(
        renderToStaticMarkup(createElement(RecordsRequestsSection, { requests: [ONE_REQUEST] })),
      ),
    ],
  ]
}

function engineLabels(): string[][] {
  return [
    ...CORE_STATES.map((state) => ['state', state, stateLabel(state)]),
    ...Object.entries(START_EVENT_LABELS).map(([key, label]) => ['start event', key, label]),
    ...Object.entries(OUTCOME_LABELS).map(([key, label]) => ['outcome', key, label]),
    ...RECIPIENT_ROLES.map((role) => ['recipient role', role, recipientRoleLabel(role)]),
    ...APPEAL_WORDS.map((name) => ['appeal words', name, appealWords[name]()]),
    ['certification request', certificationWords.requestToGoverningBody()],
    ...CERTIFICATION_OUTCOMES.map((outcome) => [
      'certification',
      outcome,
      certificationWords.certificationPhrase(outcome),
      certificationWords.certificationActivity(outcome),
    ]),
    ...certificationWords
      .certificationOptions()
      .map(([key, label]) => ['certification option', key, label]),
  ]
}

function exemptions(): string[][] {
  return exemptionChoices().map((choice) => [choice.key, choice.label])
}

export function labelPin(pack: StatePack): string {
  return withPackForTest(pack, () =>
    renderPin([
      { title: 'Pack words', rows: packWords() },
      { title: 'Records request copy', rows: recordsCopy() },
      { title: 'Engine labels', rows: engineLabels() },
      { title: 'Exemptions', rows: exemptions() },
    ]),
  )
}
