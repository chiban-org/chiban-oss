import { afterAll, describe, expect, it } from 'vitest'
import type { CaseFactContext } from '@/features/lifecycle/facts/caseFacts'
import { factContextOf } from '@/features/lifecycle/facts/evaluate'
import { packById, setActivePackForTest } from '@/features/packs/registry'
import { FACT_NAMES } from '@/features/packs/schema/vocabulary/otherCases'
import { unqueryable } from '@/test/unqueryable'
import { otherCaseConditionsIn } from './conditions'
import { loadFacts } from './index'

const signal = new AbortController().signal
const CONTEXT: CaseFactContext = factContextOf({
  classification: null,
  dwellingUnits: null,
  afterTheFact: false,
})

afterAll(() => {
  setActivePackForTest(null)
})

describe('facts over other cases in the real packs', () => {
  it.each(['nh', 'me', 'ky'])('%s names none of them and loads them with no query', async (id) => {
    const pack = packById(id)
    expect(otherCaseConditionsIn(pack.manifest)).toEqual([])
    setActivePackForTest(pack)
    const ref = { kind: 'application' as const, id: '00000000-0000-0000-0000-000000000000' }
    expect(await loadFacts(unqueryable, ref, CONTEXT, signal)).toEqual({})
  })

  it('collects every fact the module declares', () => {
    const named = FACT_NAMES.map((fact) => ({ fact }))
    expect(otherCaseConditionsIn([named]).map((c) => c.fact)).toEqual([...FACT_NAMES])
  })
})
