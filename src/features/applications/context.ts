import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigPins } from '@/features/config/bindings'
import { getVersion } from '@/features/config/store'
import type { FieldValue, ProjectFacts } from '@/features/forms/validateSubmission'
import type { LocalOptionValues } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { type CoreState, coreEquivalentOf } from './states'

export interface ApplicationContext {
  id: string
  number: string
  projectId: string
  state: CoreState
  stateKey: string
  stateCategory: StateCategory
  substep: string | null
  rowVersion: number
  lifecycleKey: string | null
  lifecycleVersion: number | null
  facts: ProjectFacts
  values: Record<string, FieldValue>
  typeBody: ApplicationTypeBody
  pins: ConfigPins
  receivedDate: CivilDate | null
  completedDate: CivilDate | null
  decidedOn: CivilDate | null
  issuedOn: CivilDate | null
  closureReason: string | null
  permitRevision: number
  permitCorrectedOn: CivilDate | null
  applicability: LocalOptionValues | null
}

export async function loadApplicationContext(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<ApplicationContext | null> {
  signal.throwIfAborted()
  const [row] = await db.select().from(applications).where(eq(applications.id, applicationId))
  if (row === undefined) return null
  const pins = row.configPins as ConfigPins
  const type = await getVersion(db, pins.applicationType, signal)
  if (type === null) return null
  return {
    id: row.id,
    number: row.number,
    projectId: row.projectId,
    state: coreEquivalentOf(row.state, row.stateCategory, row.lifecycleKey !== null),
    stateKey: row.state,
    stateCategory: row.stateCategory,
    substep: row.substep,
    rowVersion: row.rowVersion,
    lifecycleKey: row.lifecycleKey,
    lifecycleVersion: row.lifecycleVersion,
    facts: row.facts as ProjectFacts,
    values: row.values as Record<string, FieldValue>,
    typeBody: type.body as ApplicationTypeBody,
    pins,
    receivedDate: row.receivedDate as CivilDate | null,
    completedDate: row.completedDate as CivilDate | null,
    decidedOn: row.decidedOn as CivilDate | null,
    issuedOn: row.issuedOn as CivilDate | null,
    closureReason: row.closureReason,
    permitRevision: row.permitRevision,
    permitCorrectedOn: row.permitCorrectedOn as CivilDate | null,
    applicability: row.applicability as LocalOptionValues | null,
  }
}
