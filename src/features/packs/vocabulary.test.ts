import { describe, expect, it } from 'vitest'
import { exactDetail } from '@/components/staff/search/searchOptions'
import { CAPABILITIES } from '@/constants/capabilities'
import {
  appealResultLabel,
  appealStepResultLabel,
  appealToBoard,
  linkedPlanningDecisionLabel,
  motionForRehearing,
  rehearingDecision,
} from '@/features/appeals/appealWords'
import { certificationPhrase } from '@/features/boards/certificationWords'
import { START_EVENT_LABELS } from '@/features/clocks/explainClock'
import { OUTCOME_LABELS } from '@/features/decisions/labels'
import { restraintIssuer } from '@/features/enforcement/restraintWords'
import { defaultWordingFor } from '@/features/notifications/wording/wordingDefaults'
import { withPackForTest } from '@/features/packs/registry'
import {
  boardAbbrev,
  boardLabel,
  boardShort,
  governingBody,
  packVocabulary,
  recordsLaw,
  recordsRequest,
  rehearingWords,
} from '@/features/packs/vocabulary'
import { mergeFieldLabel } from '@/features/templates/mergeFieldLabels'
import { XX_PACK } from '@/test/packs/xx'

describe('vocabulary under a fictional pack', () => {
  it('reads every word from the active pack', () => {
    withPackForTest(XX_PACK, () => {
      expect(recordsLaw()).toBe('Open Records')
      expect(recordsRequest()).toBe('Open Records inquiry')
      expect(governingBody()).toBe('town council')
      expect(boardLabel('review_panel')).toBe('Vellmora Review Panel')
      expect(boardShort('review_panel')).toBe('Review Panel')
      expect(boardAbbrev('review_panel')).toBe('Review Panel')
    })
  })

  it('carries those words into engine copy', () => {
    withPackForTest(XX_PACK, () => {
      expect(CAPABILITIES['rtk.manage']).toBe(
        'Log Open Records inquiries, respond, withhold, and release records',
      )
      expect(appealToBoard()).toBe('Appeal to the Review Panel')
      expect(certificationPhrase('certified')).toBe('certified by the town council')
      expect(restraintIssuer('appeals')).toBe('the Review Panel')
    })
  })

  it('takes the rehearing word from the pack', () => {
    withPackForTest(XX_PACK, () => {
      expect(rehearingWords()).toEqual({
        noun: 'appeal rehearing',
        capitalised: 'Appeal rehearing',
        article: 'an',
      })
      expect(motionForRehearing()).toBe('Motion for appeal rehearing')
      expect(rehearingDecision()).toBe('Appeal rehearing decision')
      expect(appealResultLabel()).toBe('Result, for a Review Panel or appeal rehearing decision')
      expect(appealStepResultLabel()).toBe(
        'Result, for an appeal rehearing decision or a decision after appeal',
      )
      expect(OUTCOME_LABELS.rehearing_granted).toBe('Appeal rehearing granted')
      expect(OUTCOME_LABELS.rehearing_denied).toBe('Appeal rehearing denied')
      expect(START_EVENT_LABELS.rehearing_vote).toBe('Appeal rehearing vote')
    })
  })

  it('puts the appeals board article before its name in appeal labels', () => {
    const boardTypes = XX_PACK.manifest.boardTypes.map((t) =>
      t.function === 'appeals' || t.function === 'planning' ? { ...t, article: 'an' as const } : t,
    )
    withPackForTest({ ...XX_PACK, manifest: { ...XX_PACK.manifest, boardTypes } }, () => {
      expect(appealResultLabel()).toBe('Result, for an Review Panel or appeal rehearing decision')
      expect(linkedPlanningDecisionLabel()).toContain('part of an ')
    })
  })

  it('builds client-side words from a vocabulary value, not from the active pack', () => {
    const words = withPackForTest(XX_PACK, () => packVocabulary())
    expect(exactDetail('request', words)).toBe('Open Records inquiry')
    expect(mergeFieldLabel('signer.zba_chair.name', words)).toBe('Vellmora Review Panel chair name')
    expect(
      defaultWordingFor({ ...words, recordsAcknowledgement: false }).rtk_letter_sent.subject,
    ).toBe('Letter about Open Records inquiry {{request.number}}')
    expect(mergeFieldLabel('signer.zba_chair.name', packVocabulary())).toBe(
      'Zoning Board of Adjustment chair name',
    )
  })
})
