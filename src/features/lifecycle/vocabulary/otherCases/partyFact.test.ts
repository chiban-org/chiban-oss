import { describe, expect, it } from 'vitest'
import { issuesOf } from '@/test/packs/xx/vocabulary/helpers'
import { XX_PARTIES_PACK } from '@/test/packs/xx/vocabulary/otherCasesParties'
import type { CivilDate } from '@/types/civilDate'
import { partyHolds, type RegisteredPartyFact } from './partyFact'

const manifest = XX_PARTIES_PACK.manifest
const kind = manifest.partyKinds?.[0]
const d = (s: string) => s as CivilDate

const GOOD: RegisteredPartyFact = {
  fact: 'registeredParty',
  role: 'xx.reviewing_provider',
  status: ['active'],
  credentialValid: true,
}

describe('registered party facts', () => {
  it('parses the party pack with no issue', () => {
    expect(issuesOf(manifest)).toEqual([])
  })

  it('refuses a party fact with no party kinds and a party kind declared twice', () => {
    expect(issuesOf({ ...manifest, partyKinds: [] })).toContain(
      'a condition reads a registered party, but the pack declares no party kinds',
    )
    const twice = kind === undefined ? [] : [kind, kind]
    expect(issuesOf({ ...manifest, partyKinds: twice })).toContain(
      'party kind xx.private_provider is declared twice',
    )
  })

  it('needs a credential with no expiry or one that has not passed', () => {
    const party = { id: 'p', status: 'active' as const, credential: true, expiresOn: null }
    expect(partyHolds([party], GOOD, d('2030-01-01'))).toBe(true)
    expect(partyHolds([{ ...party, credential: false }], GOOD, d('2027-01-01'))).toBe(false)
    expect(partyHolds([{ ...party, expiresOn: d('2027-06-30') }], GOOD, d('2027-07-01'))).toBe(
      false,
    )
    expect(partyHolds([{ ...party, status: 'revoked' }], GOOD, d('2027-01-01'))).toBe(false)
  })
})
