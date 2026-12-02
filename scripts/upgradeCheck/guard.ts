const DATABASE_URL_LINE = /^\s*DATABASE_URL\s*=\s*(.*)$/

export function databaseUrlFromEnvFile(text: string): string | null {
  for (const line of text.split('\n')) {
    const match = DATABASE_URL_LINE.exec(line)
    if (match?.[1] !== undefined) return match[1].trim().replace(/^(['"])(.*)\1$/, '$2')
  }
  return null
}

function databaseAddress(url: string): string {
  const parsed = new URL(url)
  return `${parsed.hostname}:${parsed.port}${parsed.pathname}`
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
