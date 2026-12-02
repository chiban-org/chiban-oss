const DATABASE_URL_LINE = /^\s*DATABASE_URL\s*=\s*(.*)$/

export function databaseUrlFromEnvFile(text: string): string | null {
  for (const line of text.split('\n')) {
    const match = DATABASE_URL_LINE.exec(line)
    if (match?.[1] !== undefined) return match[1].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return null
}

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]', '0.0.0.0'])
const LOOPBACK = 'loopback'
const POSTGRES_DEFAULT_PORT = '5432'

function databaseAddress(url: string): string {
  const parsed = new URL(url)
  const host = parsed.hostname.toLowerCase()
  const port = parsed.port === '' ? POSTGRES_DEFAULT_PORT : parsed.port
  const name = decodeURIComponent(parsed.pathname.slice(1))
  return `${LOOPBACK_HOSTS.has(host) ? LOOPBACK : host}:${port}/${name}`
}

export function scratchDatabaseRefusal(
  scratchUrl: string | undefined,
  devUrl: string | null,
): string | null {
  if (scratchUrl === undefined || scratchUrl.trim() === '') {
    return 'export DATABASE_URL pointing at a scratch database'
  }
  if (devUrl === null) return 'cannot read DATABASE_URL from the main checkout .env to compare'
  if (scratchUrl === devUrl || databaseAddress(scratchUrl) === databaseAddress(devUrl)) {
    return 'DATABASE_URL is the dev database from the main checkout .env'
  }
  return null
}

export interface BeforeCodeFacts {
  readonly beforeTree: string
  readonly headTree: string
  readonly beforeIsAncestor: boolean
}

export function beforeCodeRefusal(facts: BeforeCodeFacts): string | null {
  if (facts.beforeTree === facts.headTree) {
    return '--before has the same tree as HEAD for src, packs and drizzle, so both sides would run the same code'
  }
  if (!facts.beforeIsAncestor) return '--before is not an ancestor of HEAD'
  return null
}
