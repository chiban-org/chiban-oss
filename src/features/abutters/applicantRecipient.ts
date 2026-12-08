import { and, asc, eq, sql } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications, projectParties, projects, users } from '@/db/schema'
import { makeRecipient } from '@/features/abutters/recipientBasis'
import type { Recipient } from '@/features/abutters/resolution'
import type { IncompleteReason } from '@/features/abutters/types'
import { formApplicantName, namedParty } from '@/features/applications/applicantName'
import { type PartyOnRecord, substitutedPartyOf } from '@/features/parties/currentParty'
import type { CivilDate } from '@/types/civilDate'

const FORM_ADDRESS_FIELD = 'applicant_mailing_address'

export async function applicationValues(
  db: DbOrTx,
  applicationId: string,
): Promise<Record<string, unknown>> {
  const [row] = await db
    .select({ values: applications.values })
    .from(applications)
    .where(eq(applications.id, applicationId))
  return (row?.values ?? {}) as Record<string, unknown>
}

export async function applicantName(
  db: DbOrTx,
  applicationId: string,
  values: Record<string, unknown>,
): Promise<string | null> {
  const [row] = await db
    .select({ name: projectParties.name, displayName: users.displayName })
    .from(applications)
    .innerJoin(projects, eq(projects.id, applications.projectId))
    .innerJoin(projectParties, eq(projectParties.projectId, projects.id))
    .leftJoin(users, eq(users.id, projectParties.userId))
    .where(
      and(
        eq(applications.id, applicationId),
        eq(projectParties.role, 'applicant'),
        sql`${projectParties.removedAt} is null`,
      ),
    )
    .orderBy(asc(projectParties.addedAt))
    .limit(1)
  const fromForm = formApplicantName(values)
  if (row === undefined) return fromForm
  return fromForm ?? namedParty(row.name) ?? row.displayName ?? null
}

export async function substitutedApplicant(
  db: DbOrTx,
  applicationId: string,
  on: CivilDate,
  signal: AbortSignal,
): Promise<PartyOnRecord | null> {
  const ref = { kind: 'application', id: applicationId } as const
  return await substitutedPartyOf(db, ref, { role: 'applicant', on }, signal)
}

async function applicantOnRecord(
  db: DbOrTx,
  applicationId: string,
  substituted: PartyOnRecord | null,
): Promise<PartyOnRecord> {
  if (substituted !== null) return substituted
  const values = await applicationValues(db, applicationId)
  const address = new Map(Object.entries(values)).get(FORM_ADDRESS_FIELD)
  return {
    name: (await applicantName(db, applicationId, values)) ?? '',
    address: typeof address === 'string' ? address : null,
  }
}

export async function applicantRecipient(
  db: DbOrTx,
  applicationId: string,
  incomplete: IncompleteReason[],
  substituted: PartyOnRecord | null = null,
): Promise<Recipient> {
  const party = await applicantOnRecord(db, applicationId, substituted)
  const entry = makeRecipient(party.name === '' ? null : party.name, party.address, {
    roles: ['applicant'],
    parcelIds: [],
    provenance: [
      {
        source: 'application_form',
        ref: applicationId,
        asOf: null,
        ageDays: null,
        state: 'entered',
      },
    ],
  })
  if (entry.status === 'incomplete_data') {
    incomplete.push({
      role: 'applicant',
      code: entry.name === '' ? 'owner_missing' : 'address_missing',
      detail:
        entry.name === ''
          ? 'The application has no applicant name on record.'
          : 'The application has no applicant mailing address.',
    })
  }
  return entry
}
