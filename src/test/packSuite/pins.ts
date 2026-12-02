import { existsSync, readdirSync } from 'node:fs'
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

function pinFileName(scenario: string, caseLabel: string | undefined): string {
  const name = caseLabel === undefined ? scenario : `${scenario}--${caseSlug(caseLabel)}`
  return `${name}.txt`
}

function pinDirectory(packId: string): string {
  return join(dirname(fileURLToPath(import.meta.url)), 'pins', packId)
}

export function pinPath(packId: string, scenario: string, caseLabel?: string): string {
  return join(pinDirectory(packId), pinFileName(scenario, caseLabel))
}

export function pinSetIssues(
  scenario: string,
  fileNames: readonly string[],
  caseLabels: readonly (string | undefined)[],
): string[] {
  const rendered = new Set(caseLabels.map((label) => pinFileName(scenario, label)))
  const orphans = fileNames
    .filter((name) => name === `${scenario}.txt` || name.startsWith(`${scenario}--`))
    .filter((name) => !rendered.has(name))
    .sort()
    .map((name) => `${name} is recorded but nothing rendered it.`)
  return caseLabels.length === 0 ? [`Nothing rendered a ${scenario} pin.`, ...orphans] : orphans
}

export function pendingPinIssues(
  scenario: string,
  fileNames: readonly string[],
  caseLabels: readonly (string | undefined)[],
): string[] {
  const recorded = fileNames
    .filter((name) => name === `${scenario}.txt` || name.startsWith(`${scenario}--`))
    .sort()
    .map((name) => `${name} is recorded but the scenario is pending.`)
  const named =
    caseLabels.length === 0
      ? []
      : [`${scenario} is pending but names cases: ${caseLabels.join(', ')}.`]
  return [...recorded, ...named]
}

export function expectPinSet(
  packId: string,
  scenario: string,
  caseLabels: readonly (string | undefined)[],
  pending = false,
): void {
  const directory = pinDirectory(packId)
  const fileNames = existsSync(directory) ? readdirSync(directory) : []
  const issues = pending
    ? pendingPinIssues(scenario, fileNames, caseLabels)
    : pinSetIssues(scenario, fileNames, caseLabels)
  expect(issues).toEqual([])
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
  const record = process.env.PACK_SUITE_RECORD === '1'
  const lineCount = text.split('\n').length - 1
  const message = pinGuardMessage(path, record, existsSync(path), lineCount)
  if (message !== null) expect.fail(message)
  await expect(text).toMatchFileSnapshot(path)
}
