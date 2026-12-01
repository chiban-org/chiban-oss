import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'

export interface PinSection {
  readonly title: string
  readonly rows: readonly (readonly (string | null)[])[]
  readonly ordered?: boolean
}

const MAX_PIN_LINES = 250

export function renderPin(sections: readonly PinSection[]): string {
  const blocks = sections.map((section) => {
    const lines = section.rows.map((row) => row.map((field) => field ?? 'none').join(' | '))
    const body = section.ordered ? lines : [...lines].sort()
    return [`## ${section.title}`, ...body].join('\n')
  })
  return `${blocks.join('\n')}\n`
}

export function caseSlug(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function pinPath(packId: string, scenario: string, caseLabel?: string): string {
  const name = caseLabel === undefined ? scenario : `${scenario}--${caseSlug(caseLabel)}`
  return join(dirname(fileURLToPath(import.meta.url)), 'pins', packId, `${name}.txt`)
}

export function pinGuardMessage(
  path: string,
  record: boolean,
  exists: boolean,
  lineCount: number,
): string | null {
  if (lineCount > MAX_PIN_LINES) return `${path} would have ${lineCount} lines. Split this case.`
  if (!record && !exists)
    return `No pin at ${path}. Record pins on unmodified engine code with PACK_SUITE_RECORD=1.`
  return null
}

export async function expectPin(
  packId: string,
  scenario: string,
  text: string,
  caseLabel?: string,
): Promise<void> {
  const path = pinPath(packId, scenario, caseLabel)
  // eslint-disable-next-line no-restricted-properties
  const record = process.env.PACK_SUITE_RECORD === '1'
  const lineCount = text.split('\n').length - 1
  const message = pinGuardMessage(path, record, existsSync(path), lineCount)
  if (message !== null) expect.fail(message)
  await expect(text).toMatchFileSnapshot(path)
}
