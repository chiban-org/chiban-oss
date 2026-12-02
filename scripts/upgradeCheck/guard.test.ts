import { describe, expect, it } from 'vitest'
import { databaseUrlFromEnvFile, scratchDatabaseRefusal } from './guard'

const DEV = 'postgres://dev:secret@localhost:5434/devdb'

describe('databaseUrlFromEnvFile', () => {
  it('reads the DATABASE_URL line', () => {
    expect(databaseUrlFromEnvFile(`PORT=3000\nDATABASE_URL=${DEV}\nX=1\n`)).toBe(DEV)
  })

  it('strips surrounding quotes', () => {
    expect(databaseUrlFromEnvFile(`DATABASE_URL="${DEV}"`)).toBe(DEV)
  })

  it('returns null without the line', () => {
    expect(databaseUrlFromEnvFile('PORT=3000\n')).toBeNull()
  })
})

describe('scratchDatabaseRefusal', () => {
  it('refuses a missing scratch url', () => {
    expect(scratchDatabaseRefusal(undefined, DEV)).toMatch(/DATABASE_URL/)
  })

  it('refuses the dev database url', () => {
    expect(scratchDatabaseRefusal(DEV, DEV)).toMatch(/dev database/)
  })

  it('refuses the dev database reached with other credentials', () => {
    expect(scratchDatabaseRefusal('postgres://other:pw@localhost:5434/devdb', DEV)).toMatch(
      /dev database/,
    )
  })

  it('accepts another database on the same server', () => {
    expect(scratchDatabaseRefusal('postgres://dev:secret@localhost:5434/scratch', DEV)).toBeNull()
  })

  it('refuses when the dev url is unknown', () => {
    expect(scratchDatabaseRefusal('postgres://dev:secret@localhost:5434/scratch', null)).toMatch(
      /\.env/,
    )
  })
})
