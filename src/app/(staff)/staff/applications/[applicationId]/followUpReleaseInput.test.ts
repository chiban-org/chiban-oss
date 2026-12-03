import { describe, expect, it } from 'vitest'
import type { CivilDate } from '@/types/civilDate'
import { releaseInput } from './followUpReleaseInput'

const d = (s: string) => s as CivilDate

describe('the release fields on the filing form', () => {
  it('sends no release when both fields are blank', () => {
    expect(releaseInput({ releaseFiledOn: null, releaseReference: null })).toEqual({
      ok: true,
      value: {},
    })
  })

  it('sends both when both are given', () => {
    expect(
      releaseInput({ releaseFiledOn: d('2027-09-30'), releaseReference: 'Book 430 page 13' }),
    ).toEqual({
      ok: true,
      value: { release: { filedOn: '2027-09-30', reference: 'Book 430 page 13' } },
    })
  })

  it('asks for the release date when only the reference is given', () => {
    expect(releaseInput({ releaseFiledOn: null, releaseReference: 'Book 430 page 13' })).toEqual({
      ok: false,
      error: 'releaseFiledOn',
    })
  })

  it('asks for the release reference when only the date is given', () => {
    expect(releaseInput({ releaseFiledOn: d('2027-09-30'), releaseReference: null })).toEqual({
      ok: false,
      error: 'releaseReference',
    })
  })
})
