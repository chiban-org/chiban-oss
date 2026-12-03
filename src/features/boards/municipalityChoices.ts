import { asc, eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applicationMunicipalities } from '@/db/schema'
import { getRegionalContacts } from '@/features/boards/regionalContacts'

export interface MunicipalityChoices {
  text: string
  options: { key: string; name: string }[]
  abutting: string[]
  included: string[]
}

export async function loadMunicipalityChoices(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<MunicipalityChoices> {
  const contacts = await getRegionalContacts(db, signal)
  const listed = await db
    .select()
    .from(applicationMunicipalities)
    .where(eq(applicationMunicipalities.applicationId, applicationId))
    .orderBy(asc(applicationMunicipalities.municipalityKey))
  const nameOf = (key: string) => contacts.municipalities.find((m) => m.key === key)?.name ?? key
  return {
    text:
      listed.length === 0
        ? 'No abutting or included municipalities are recorded.'
        : `Recorded: ${listed.map((m) => `${nameOf(m.municipalityKey)} (${m.relation === 'includes' ? 'included' : 'abutting'})`).join(', ')}.`,
    options: contacts.municipalities.map((m) => ({ key: m.key, name: m.name })),
    abutting: listed.filter((m) => m.relation === 'abutting').map((m) => m.municipalityKey),
    included: listed.filter((m) => m.relation === 'includes').map((m) => m.municipalityKey),
  }
}
