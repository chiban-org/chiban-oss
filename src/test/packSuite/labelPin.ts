import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { RecordsRequestsSection } from '@/components/portal/RecordsRequestsSection'
import { CAPABILITIES } from '@/constants/capabilities'
import { packAgencies } from '@/features/abutters/agencies'
import { recipientRoleLabel } from '@/features/abutters/recipientRoleLabels'
import { ENGINE_RECIPIENT_ROLES } from '@/features/abutters/roles'
import * as appealWords from '@/features/appeals/appealWords'
import { packBoardTypes } from '@/features/boards/boardFunctions'
import * as certificationWords from '@/features/boards/certificationWords'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { demoPersonas } from '@/features/demo/personas'
import { withPackForTest } from '@/features/packs/registry'
import type { StatePack } from '@/features/packs/schema'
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

const CERTIFICATION_OUTCOMES = ['pending', 'certified', 'refused'] as const

export const LABEL_PIN_STATE_KEYS = [
  'draft',
  'submitted',
  'under_review',
  'decided',
  'issued',
  'closed',
  'denied',
  'withdrawn',
  'expired',
  'suspended',
] as const

const DRAFT_LABEL = 'Draft'

function stateRowLabel(pack: StatePack, key: string): string {
  if (key === 'draft') return DRAFT_LABEL
  const declared = (pack.manifest.lifecycles ?? [])
    .filter((l) => l.caseKind === 'application')
    .flatMap((l) => l.states)
    .find((s) => s.key === key)
  if (declared !== undefined) return declared.label
  return key === SUSPENDED_KEY ? suspensionHoldLabel(pack) : key
}

const SUSPENDED_KEY = 'suspended'
const SUSPENDED_FALLBACK = 'Suspended'

function suspensionHoldLabel(pack: StatePack): string {
  const { appealSuspension, enforcementSuspension } = pack.manifest.roles.holds
  const labelOf = (key: string | null) =>
    (pack.manifest.holdKinds ?? []).find((k) => k.key === key)?.statusLabel
  return labelOf(appealSuspension) ?? labelOf(enforcementSuspension) ?? SUSPENDED_FALLBACK
}

function appealWordTexts(): string[] {
  return Object.values(appealWords)
    .filter((entry): entry is () => string => typeof entry === 'function' && entry.length === 0)
    .map((word) => word())
}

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
    ...packBoardTypes().map(({ key: kind }) => [
      'board',
      vocabulary.boardLabel[kind] ?? '',
      boardShort(kind),
      boardAbbrev(kind),
      boardLabel(kind),
    ]),
  ]
}

function recordsCopy(): string[][] {
  return [
    ['records manage capability', CAPABILITIES['rtk.manage']],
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
    ...redactPurposeOptions().map(([, label]) => ['redact purpose', label]),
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

export function stateRows(pack: StatePack): string[][] {
  return LABEL_PIN_STATE_KEYS.map((key) => ['state', stateRowLabel(pack, key)])
}

function engineLabels(pack: StatePack): string[][] {
  return [
    ...stateRows(pack),
    ...Object.values(START_EVENT_LABELS).map((label) => ['start event', label]),
    ...Object.values(OUTCOME_LABELS).map((label) => ['outcome', label]),
    ...[...ENGINE_RECIPIENT_ROLES, ...packAgencies().map((a) => a.key)].map((role) => [
      'recipient role',
      recipientRoleLabel(role),
    ]),
    ...appealWordTexts().map((text) => ['appeal words', text]),
    ['certification request', certificationWords.requestToGoverningBody()],
    ...CERTIFICATION_OUTCOMES.map((outcome) => [
      'certification',
      certificationWords.certificationPhrase(outcome),
      certificationWords.certificationActivity(outcome),
    ]),
    ...certificationWords
      .certificationOptions()
      .map(([, label]) => ['certification option', label]),
  ]
}

function exemptions(): string[][] {
  return exemptionChoices().map((choice) => ['exemption', choice.label])
}

export function labelPin(pack: StatePack): string {
  return withPackForTest(pack, () =>
    renderPin([
      { title: 'Pack words', rows: packWords() },
      { title: 'Records request copy', rows: recordsCopy() },
      { title: 'Engine labels', rows: engineLabels(pack) },
      { title: 'Exemptions', rows: exemptions() },
    ]),
  )
}
