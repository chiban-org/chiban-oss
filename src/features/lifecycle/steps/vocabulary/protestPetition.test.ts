import { describe, expect, it } from 'vitest'
import { protestOutcome, signersProblem } from './protestPetition'

const P1 = '0b6c3f2e-1d4a-4c8e-9f10-2a6f8e1d4b11'
const P2 = '5e2a9c1b-7d3f-4b6a-8c20-1f9e7d6c5b22'
const AREA = { measure: 'area', thresholdBps: 2000 } as const

describe('protest petition', () => {
  it('is valid at the threshold share', () => {
    expect(protestOutcome(AREA, `${P1} | 1200\n${P2} | 800`)).toBe('valid')
    expect(protestOutcome(AREA, `${P1} | 1999`)).toBe('insufficient')
  })

  it('refuses a malformed line, a repeated parcel and shares over the whole', () => {
    expect(signersProblem(`${P1} | twelve`)).toBe('signer_line_malformed')
    expect(signersProblem(`${P1} | 100\n${P1} | 200`)).toBe(`duplicate_signer:${P1}`)
    expect(signersProblem(`${P1} | 6000\n${P2} | 5000`)).toBe('signer_shares_exceed_whole')
    expect(signersProblem(`${P1} | 1200\n\n${P2} | 800`)).toBeNull()
  })

  it('refuses the same parcel written in another case', () => {
    expect(signersProblem(`${P1.toUpperCase()} | 1000\n${P1} | 1000`)).toBe(
      `duplicate_signer:${P1}`,
    )
  })
})
