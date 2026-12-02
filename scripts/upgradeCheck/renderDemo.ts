import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { db, pool } from '@/db/client'
import { actorFor } from '@/features/demo/seedPermitSupport'
import { townToday } from '@/features/town/today'
import { applicationPage, demoApplications } from './applicationPage'
import { demoNoticeSets, noticeSetRows } from './noticePage'
import {
  fileSlug,
  loadSections,
  type PageContext,
  type PageSection,
  pageText,
  sectionErrors,
} from './pageText'
import { appealRegisterRows, demoRequests, packRows, requestPageRows } from './recordsPage'

const renderErrors: string[] = []

function write(outDir: string, rel: string, sections: readonly PageSection[]): void {
  renderErrors.push(...sectionErrors(rel, sections))
  const full = path.join(outDir, rel)
  mkdirSync(path.dirname(full), { recursive: true })
  writeFileSync(full, pageText(sections))
}

async function render(outDir: string, now: Date): Promise<readonly [string, number][]> {
  const signal = AbortSignal.timeout(600_000)
  const staff = await actorFor(db, 'admin', signal)
  const context: PageContext = { db, staff, now, signal }
  const today = await townToday(db, now, signal)
  write(outDir, 'pack.txt', [{ title: 'Pack', rows: packRows() }])
  write(outDir, 'clock.txt', [{ title: 'Rendered at', rows: [[now.toISOString(), today]] }])
  const sets = await demoNoticeSets(db)
  const applications = await demoApplications(db)
  for (const application of applications) {
    const own = sets.filter((set) => set.applicationId === application.id)
    const sections = await applicationPage(context, application, own)
    write(outDir, `applications/${fileSlug(application.number)}.txt`, sections)
  }
  const unattached = sets.filter((set) => set.applicationId === null)
  for (const [index, set] of unattached.entries()) {
    const sections = await loadSections([
      [`Notices ${set.subjectKind} ${set.anchorDate}`, () => noticeSetRows(db, set.id)],
    ])
    write(
      outDir,
      `notices/${fileSlug(`${set.subjectKind}-${set.anchorDate}-${index}`)}.txt`,
      sections,
    )
  }
  const requests = await demoRequests(db)
  for (const request of requests) {
    const sections = await loadSections([
      [`Request ${request.number}`, () => requestPageRows(context, request, today)],
    ])
    write(outDir, `requests/${fileSlug(request.number)}.txt`, sections)
  }
  const register = await loadSections([['Appeal register', () => appealRegisterRows(context)]])
  write(outDir, 'appeal-register.txt', register)
  return [
    ['applications', applications.length],
    ['notice sets', sets.length],
    ['records requests', requests.length],
    ['appeal register lines', register[0]?.rows.length ?? 0],
  ]
}

export async function renderDemo(outDir: string, now: Date): Promise<number> {
  try {
    const counts = await render(outDir, now)
    write(outDir, 'counts.txt', [
      { title: 'Counts', rows: counts.map(([what, n]) => [what, String(n)]) },
    ])
    const empty = counts.filter(([what, n]) => n === 0 && what !== 'appeal register lines')
    if (empty.length > 0) {
      console.error(`nothing rendered for: ${empty.map(([what]) => what).join(', ')}`)
    }
    if (renderErrors.length > 0) {
      console.error(`render errors in ${outDir}:\n${renderErrors.join('\n')}`)
    }
    return empty.length > 0 || renderErrors.length > 0 ? 1 : 0
  } finally {
    await pool.end()
  }
}
