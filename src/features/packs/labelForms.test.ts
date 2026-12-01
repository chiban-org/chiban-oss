import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { RecordsRequestsSection } from '@/components/portal/RecordsRequestsSection'
import { recordsTaskText } from '@/components/public/HomeContent'
import { CAPABILITIES } from '@/constants/capabilities'
import { appealStepResultLabel } from '@/features/appeals/appealWords'
import { demoPersonas } from '@/features/demo/personas'
import { capitalisedWithArticle, countedLabel, withArticle } from '@/features/packs/labelForms'
import { packById, withPackForTest } from '@/features/packs/registry'
import {
  logRequestTitle,
  receivedThanks,
  redactPurposeOptions,
  releaseHintWithoutRequest,
  requestsNoPermissionAction,
  requestsTitle,
} from '@/features/rtk/requestCopy'
import { dueThisWeekLabel, overdueRequestsLabel } from '@/features/staffHome/recordsHome'
import { XX_PACK } from '@/test/packs/xx'
import { parseCivilDate } from '@/types/civilDate'

const forms = {
  singular: 'Open Records inquiry',
  plural: 'Open Records inquiries',
  article: 'an',
} as const

describe('label forms', () => {
  it('puts the article before the singular', () => {
    expect(withArticle(forms)).toBe('an Open Records inquiry')
  })

  it('capitalises the article', () => {
    expect(capitalisedWithArticle(forms)).toBe('An Open Records inquiry')
  })

  it('picks the form by count', () => {
    expect(countedLabel(forms, 1)).toBe('Open Records inquiry')
    expect(countedLabel(forms, 2)).toBe('Open Records inquiries')
    expect(countedLabel(forms, 0)).toBe('Open Records inquiries')
    expect(countedLabel(forms)).toBe('Open Records inquiries')
  })

  it('each pack declares its records request forms', () => {
    expect(packById('nh').labels.recordsRequest).toEqual({
      singular: 'Right-to-Know request',
      plural: 'Right-to-Know requests',
      article: 'a',
    })
    expect(packById('me').labels.recordsRequest).toEqual({
      singular: 'FOAA request',
      plural: 'FOAA requests',
      article: 'a',
    })
    expect(XX_PACK.labels.recordsRequest).toEqual(forms)
  })
})

function civil(value: string) {
  const parsed = parseCivilDate(value)
  if (!parsed.ok) throw new Error(value)
  return parsed.value
}

const RECORDS_COPY = [
  ['nh', 'Right-to-Know request', 'Right-to-Know requests', 'a', 'A'],
  ['me', 'FOAA request', 'FOAA requests', 'a', 'A'],
  ['xx', 'Open Records inquiry', 'Open Records inquiries', 'an', 'An'],
] as const

describe.each(
  RECORDS_COPY,
)('records request copy under %s', (id, singular, plural, article, capital) => {
  const pack = id === 'xx' ? XX_PACK : packById(id)

  it('builds every engine string from the label forms', () => {
    withPackForTest(pack, () => {
      expect(CAPABILITIES['rtk.manage']).toBe(
        `Log ${plural}, respond, withhold, and release records`,
      )
      const records = demoPersonas().find((p) => p.role === 'Town records custodian')
      expect(records?.summary).toBe(
        `Answers ${plural}, redacts records and manages holds and retention.`,
      )
      expect(overdueRequestsLabel(1)).toBe(`${singular} past its response day`)
      expect(overdueRequestsLabel(3)).toBe(`${plural} past their response day`)
      expect(overdueRequestsLabel()).toBe(`${plural} past their response day`)
      expect(dueThisWeekLabel(1)).toBe(`${singular} due this week`)
      expect(dueThisWeekLabel(2)).toBe(`${plural} due this week`)
      expect(requestsTitle()).toBe(plural)
      expect(requestsNoPermissionAction()).toBe(`see ${plural}`)
      expect(logRequestTitle()).toBe(`Log ${article} ${singular}`)
      expect(redactPurposeOptions()[1]).toEqual(['rtk_release', `${capital} ${singular}`])
      expect(releaseHintWithoutRequest()).toBe(
        `A copy for ${article} ${singular} is approved in the release step on the request page.`,
      )
      expect(receivedThanks()).toBe(`Thank you. The town has your ${singular}.`)
      expect(recordsTaskText()).toBe(
        `Make ${article} ${singular} for public records the town keeps.`,
      )
    })
  })

  it('heads the portal list with the plural', () => {
    withPackForTest(pack, () => {
      const html = renderToStaticMarkup(
        createElement(RecordsRequestsSection, {
          requests: [
            {
              number: 'R-1',
              receivedOn: civil('2027-03-01'),
              status: 'Open',
              due: null,
              endedOn: null,
            },
          ],
        }),
      )
      expect(html).toContain(`Your ${plural}`)
    })
  })
})

describe.each([
  ['nh', 'a rehearing'],
  ['me', 'a reconsideration'],
  ['xx', 'an appeal rehearing'],
] as const)('rehearing article under %s', (id, phrase) => {
  it('puts the pack article before the rehearing word', () => {
    withPackForTest(id === 'xx' ? XX_PACK : packById(id), () => {
      expect(appealStepResultLabel()).toBe(
        `Result, for ${phrase} decision or a decision after appeal`,
      )
    })
  })
})
