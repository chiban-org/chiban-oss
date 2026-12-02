import { afterEach, describe, expect, it } from 'vitest'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import {
  RESIDENCY_NONE,
  residencyCategoryIssue,
  residencyLabel,
  residencyQuestion,
} from '@/features/rtk/residency'
import { XX_RESIDENCY } from '@/test/packs/xx/residency'

afterEach(() => setActivePackForTest(null))

describe('residency checks', () => {
  it('accepts a category key, none, or nothing when not required', () => {
    setActivePackForTest(XX_RESIDENCY)
    expect(residencyCategoryIssue('resident', true)).toBeNull()
    expect(residencyCategoryIssue(RESIDENCY_NONE, true)).toBeNull()
    expect(residencyCategoryIssue(undefined, false)).toBeNull()
  })

  it('refuses a missing statement when required and an unknown key always', () => {
    setActivePackForTest(XX_RESIDENCY)
    expect(residencyCategoryIssue(undefined, true)).toBe('residency_required')
    expect(residencyCategoryIssue('nope', false)).toBe('unknown_residency')
  })

  it('asks nothing under a pack with no residency rule', () => {
    setActivePackForTest(packById('nh'))
    expect(residencyCategoryIssue(undefined, true)).toBeNull()
    expect(residencyCategoryIssue('resident', true)).toBeNull()
    expect(residencyQuestion()).toBeNull()
  })

  it('words the portal question with the rule citation and ends with none of these', () => {
    setActivePackForTest(XX_RESIDENCY)
    const question = residencyQuestion()
    expect(question?.prompt).toBe('Which of these describes you? (Vellmora Records Act 8)')
    expect(question?.options.map(([key]) => key)).toEqual(['resident', 'news_gathering', 'none'])
    expect(question?.options.at(-1)?.[1]).toBe('None of these')
  })

  it('labels a stored category', () => {
    setActivePackForTest(XX_RESIDENCY)
    expect(residencyLabel(null)).toBe('No statement given')
    expect(residencyLabel(RESIDENCY_NONE)).toBe('None of these')
    expect(residencyLabel('news_gathering')).toBe('A news-gathering organization')
  })
})
