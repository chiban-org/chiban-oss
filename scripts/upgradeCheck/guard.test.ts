import { describe, expect, it } from 'vitest'
import {
  beforeCodeRefusal,
  childEnvironment,
  databaseUrlFromEnvFile,
  scratchDatabaseRefusal,
} from './guard'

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

const SCRATCH = 'postgres://dev:secret@localhost:5434/chiban_upgrade_check'
const DEV_SCRATCH_NAMED = 'postgres://dev:secret@localhost:5434/chiban_upgrade_check'

describe('scratchDatabaseRefusal', () => {
  it('refuses a missing scratch url', () => {
    expect(scratchDatabaseRefusal(undefined, DEV)).toMatch(/DATABASE_URL/)
  })

  it('accepts a prefixed scratch database', () => {
    expect(scratchDatabaseRefusal(SCRATCH, DEV)).toBeNull()
  })

  it('refuses a url with no database name', () => {
    expect(scratchDatabaseRefusal('postgres://dev:secret@localhost:5434', DEV)).toMatch(
      /chiban_upgrade_/,
    )
    expect(scratchDatabaseRefusal('postgres://dev:secret@localhost:5434/', DEV)).toMatch(
      /chiban_upgrade_/,
    )
  })

  it('refuses a database without the prefix, including the dev database name', () => {
    expect(scratchDatabaseRefusal(DEV, DEV)).toMatch(/chiban_upgrade_/)
    expect(scratchDatabaseRefusal('postgres://dev:secret@localhost:5434/scratch', DEV)).toMatch(
      /chiban_upgrade_/,
    )
  })

  it('refuses a database that only contains the prefix', () => {
    expect(
      scratchDatabaseRefusal('postgres://dev:secret@localhost:5434/x_chiban_upgrade_a', DEV),
    ).toMatch(/chiban_upgrade_/)
  })

  it('refuses an unparseable url', () => {
    expect(scratchDatabaseRefusal('not a url', DEV)).toMatch(/chiban_upgrade_/)
  })

  it.each([
    DEV_SCRATCH_NAMED,
    'postgres://other:pw@127.0.0.1:5434/chiban_upgrade_check',
    'postgres://dev:secret@[::1]:5434/chiban_upgrade_check',
    'postgres://dev:secret@0.0.0.0:5434/chiban_upgrade_check',
  ])('refuses a prefixed url that is the dev database (%s)', (url) => {
    expect(scratchDatabaseRefusal(url, DEV_SCRATCH_NAMED)).toMatch(/dev database/)
  })

  it('treats a missing port as the default port', () => {
    expect(
      scratchDatabaseRefusal(
        'postgres://dev:secret@localhost:5432/chiban_upgrade_a',
        'postgres://dev:secret@127.0.0.1/chiban_upgrade_a',
      ),
    ).toMatch(/dev database/)
  })

  it('accepts the same database name on another port', () => {
    expect(
      scratchDatabaseRefusal(
        'postgres://dev:secret@localhost:5440/chiban_upgrade_check',
        DEV_SCRATCH_NAMED,
      ),
    ).toBeNull()
  })

  it('refuses when the dev url is unknown', () => {
    expect(scratchDatabaseRefusal(SCRATCH, null)).toMatch(/\.env/)
  })
})

describe('childEnvironment', () => {
  it('drops every PG variable from the operator env and the env file', () => {
    const env = childEnvironment(
      {
        PATH: '/bin',
        PGDATABASE: 'dev',
        PGHOST: 'h',
        PGPORT: '1',
        PGUSER: 'u',
        PGPASSWORD: 'p',
        PGSERVICE: 's',
        PGSSLMODE: 'x',
        DATABASE_URL: SCRATCH,
      },
      { PGDATABASE: 'dev', PGHOST: 'h', SECRET: 'x', DATABASE_URL: DEV },
    )
    expect(Object.keys(env).filter((key) => key.startsWith('PG'))).toEqual([])
    expect(env.DATABASE_URL).toBe(SCRATCH)
    expect(env.PATH).toBe('/bin')
    expect(env.SECRET).toBe('x')
  })
})

describe('beforeCodeRefusal', () => {
  const facts = {
    beforeCommit: 'f5db50fa',
    beforeTree: 'aaa',
    headTree: 'bbb',
    beforeIsAncestor: true,
    beforeHasPackSuite: true,
  }

  it('refuses a before commit without src/test/packSuite, naming the commit and the requirement', () => {
    const refusal = beforeCodeRefusal({ ...facts, beforeHasPackSuite: false })
    expect(refusal).toMatch(/f5db50fa/)
    expect(refusal).toMatch(/src\/test\/packSuite/)
  })

  it('refuses a before tree equal to the current tree', () => {
    expect(beforeCodeRefusal({ ...facts, beforeTree: 'aaa', headTree: 'aaa' })).toMatch(/same tree/)
  })

  it('refuses a before commit that is not an ancestor of HEAD', () => {
    expect(beforeCodeRefusal({ ...facts, beforeIsAncestor: false })).toMatch(/ancestor/)
  })

  it('accepts an earlier commit with a different tree', () => {
    expect(beforeCodeRefusal(facts)).toBeNull()
  })
})
