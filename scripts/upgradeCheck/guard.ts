import pg from 'pg'

const DATABASE_URL_LINE = /^\s*DATABASE_URL\s*=\s*(.*)$/

export function databaseUrlFromEnvFile(text: string): string | null {
  for (const line of text.split('\n')) {
    const match = DATABASE_URL_LINE.exec(line)
    if (match?.[1] !== undefined) return match[1].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return null
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '[::1]',
  '::1',
  '0.0.0.0',
])
const LOOPBACK = 'loopback'

export const SCRATCH_DATABASE_PREFIX = 'chiban_upgrade_'

function explicitDatabaseName(url: string): string | null {
  try {
    return decodeURIComponent(new URL(url).pathname.slice(1))
  } catch {
    return null
  }
}

export function childEnvironment(
  operator: Readonly<Record<string, string | undefined>>,
  envFileValues: Readonly<Record<string, string>>,
): Record<string, string | undefined> {
  const merged = { ...envFileValues, ...operator, DATABASE_URL: operator.DATABASE_URL }
  return Object.fromEntries(Object.entries(merged).filter(([key]) => !key.startsWith('PG')))
}

function effectiveAddress(url: string): string | null {
  try {
    new URL(url)
  } catch {
    return null
  }
  const client = new pg.Client(url)
  const database = client.database?.trim() ?? ''
  if (database === '') return null
  const host = client.host.toLowerCase()
  return `${LOOPBACK_HOSTS.has(host) ? LOOPBACK : host}:${String(client.port)}/${database}`
}

export function scratchDatabaseRefusal(
  scratchUrl: string | undefined,
  devUrl: string | null,
): string | null {
  if (scratchUrl === undefined || scratchUrl.trim() === '') {
    return 'export DATABASE_URL pointing at a scratch database'
  }
  const name = explicitDatabaseName(scratchUrl)
  if (name === null || !name.startsWith(SCRATCH_DATABASE_PREFIX)) {
    return `DATABASE_URL must name its database in the URL path, and the name must start with ${SCRATCH_DATABASE_PREFIX}`
  }
  if (devUrl === null) return 'cannot read DATABASE_URL from the main checkout .env to compare'
  const scratch = effectiveAddress(scratchUrl)
  if (scratch === null) {
    return 'cannot determine the effective database name of DATABASE_URL, so it cannot be compared with the dev database'
  }
  const dev = effectiveAddress(devUrl)
  if (dev === null) {
    return 'cannot determine the effective database name of the dev DATABASE_URL in the main checkout .env'
  }
  if (scratch === dev) {
    return 'DATABASE_URL is the dev database from the main checkout .env'
  }
  return null
}

export interface BeforeCodeFacts {
  readonly beforeCommit: string
  readonly beforeHasPackSuite: boolean
  readonly beforeTree: string
  readonly headTree: string
  readonly beforeIsAncestor: boolean
}

export function beforeCodeRefusal(facts: BeforeCodeFacts): string | null {
  if (!facts.beforeHasPackSuite) {
    return `--before commit ${facts.beforeCommit} has no src/test/packSuite, which the renderers import; use a commit that has it (the supported baseline is 1007f14c)`
  }
  if (facts.beforeTree === facts.headTree) {
    return '--before has the same tree as HEAD for src, packs and drizzle, so both sides would run the same code'
  }
  if (!facts.beforeIsAncestor) return '--before is not an ancestor of HEAD'
  return null
}
