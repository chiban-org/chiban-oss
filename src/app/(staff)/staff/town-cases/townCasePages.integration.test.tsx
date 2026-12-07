import { eq } from 'drizzle-orm'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { applications } from '@/db/schema'
import type { Actor } from '@/features/auth/actor'
import type { TestDb } from '@/test/db'
import { XX_CURATIVE_KEY, XX_CURATIVE_LABEL } from '@/test/packs/xx/townCase'
import { postAction } from '@/test/panelForm'
import {
  fileSubdivision,
  latestTownCase,
  postOpenTownCase,
  townCaseWorld,
  townMoved,
  tw,
} from '@/test/townCaseWorld'

const { openTownCaseAction } = await import('./actions')
const { default: TownCasesPage } = await import('./page')
const { default: TownCasePage } = await import('./[townCaseId]/page')

townCaseWorld()

const db = (): TestDb['db'] => tw.handle.db

async function numberOf(applicationId: string): Promise<string> {
  const [row] = await db()
    .select({ number: applications.number })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return row?.number ?? ''
}

async function townCasePageAs(actor: Actor, townCaseId: string): Promise<string> {
  await postAction(db(), actor, () => Promise.resolve({ ok: true, message: '' }), {}, new Date())
  return renderToStaticMarkup(await TownCasePage({ params: Promise.resolve({ townCaseId }) }))
}

describe('the town cases pages', () => {
  it('lists a town case by number and subject with its state', async () => {
    expect(await postOpenTownCase(openTownCaseAction, XX_CURATIVE_KEY, '2027-03-25')).toMatchObject(
      { ok: true },
    )
    const town = await latestTownCase()
    const html = renderToStaticMarkup(await TownCasesPage())
    expect(html).toContain(`${town.number}: Curative amendment challenge`)
    expect(html).toContain('Filed. Filed')
    expect(html).toContain(`>${XX_CURATIVE_LABEL}</option>`)
  })

  it('shows the applications a declaration reaches', async () => {
    const subdivision = await fileSubdivision('2027-03-02')
    expect(await postOpenTownCase(openTownCaseAction, XX_CURATIVE_KEY, '2027-03-25')).toMatchObject(
      { ok: true },
    )
    const town = await latestTownCase()
    await townMoved(town, 'declare_invalidity', '2027-04-01')
    const html = renderToStaticMarkup(
      await TownCasePage({ params: Promise.resolve({ townCaseId: town.id }) }),
    )
    expect(html).toContain('Ordinance declared invalid')
    expect(html).toContain(await numberOf(subdivision))
    expect(html).toContain('Held by the curative amendment')
    expect(html).toContain(`<dd class="text-ink">${XX_CURATIVE_LABEL}</dd>`)
  })

  it('leaves out reached applications the viewer cannot see', async () => {
    const subdivision = await fileSubdivision('2027-03-02')
    await postOpenTownCase(openTownCaseAction, XX_CURATIVE_KEY, '2027-03-25')
    const town = await latestTownCase()
    await townMoved(town, 'declare_invalidity', '2027-04-01')
    const html = await townCasePageAs(tw.world.reviewer, town.id)
    expect(html).toContain('Ordinance declared invalid')
    expect(html).not.toContain(await numberOf(subdivision))
    expect(html).not.toContain(subdivision)
  })
})
