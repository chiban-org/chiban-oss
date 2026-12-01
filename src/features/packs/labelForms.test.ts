import { describe, expect, it } from 'vitest'
import { capitalisedWithArticle, countedLabel, withArticle } from '@/features/packs/labelForms'
import { packById } from '@/features/packs/registry'
import { XX_PACK } from '@/test/packs/xx'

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
