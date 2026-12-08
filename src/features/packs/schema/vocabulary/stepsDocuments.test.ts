import { describe, expect, it } from 'vitest'
import { CASE_KINDS } from '@/features/lifecycle/caseRef'
import { keepsDocuments } from '@/features/lifecycle/store/caseRow'
import { CASE_KINDS_KEEPING_DOCUMENTS } from './stepsDocuments'

describe('the case kinds the pack check treats as keeping documents', () => {
  it('are the kinds whose case row resolves a document record', () =>
    expect([...CASE_KINDS_KEEPING_DOCUMENTS].sort()).toEqual(
      CASE_KINDS.filter((kind) => keepsDocuments(kind)).sort(),
    ))
})
