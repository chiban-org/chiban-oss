import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'

export interface PageSection {
  readonly title: string
  readonly rows: readonly (readonly (string | null)[])[]
  readonly error?: string
}

type Rows = readonly (readonly string[])[]

export type SectionLoader = readonly [string, () => Promise<Rows> | Rows]

export interface PageContext {
  readonly db: Db
  readonly staff: Actor
  readonly now: Date
  readonly signal: AbortSignal
}

export function pageText(sections: readonly PageSection[]): string {
  const blocks = sections.map((section) => {
    const lines = section.rows.map((row) => row.map((field) => field ?? 'none').join(' | '))
    return [`## ${section.title}`, ...(lines.length === 0 ? ['(empty)'] : lines)].join('\n')
  })
  return `${blocks.join('\n')}\n`
}

export function sorted(rows: readonly (readonly string[])[]): string[][] {
  return rows.map((row) => [...row]).sort((a, b) => (a.join('|') < b.join('|') ? -1 : 1))
}

export async function loadSections(loaders: readonly SectionLoader[]): Promise<PageSection[]> {
  const sections: PageSection[] = []
  for (const [title, load] of loaders) {
    try {
      sections.push({ title, rows: await load() })
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      sections.push({ title, rows: [['ERROR', error]], error })
    }
  }
  return sections
}

export function sectionErrors(file: string, sections: readonly PageSection[]): string[] {
  return sections.flatMap((section) =>
    section.error === undefined ? [] : [`${file}: ${section.title}: ${section.error}`],
  )
}

export function fileSlug(text: string): string {
  return text.replace(/[^A-Za-z0-9._-]+/g, '-')
}
