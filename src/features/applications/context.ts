import { eq } from 'drizzle-orm'
import type { DbOrTx } from '@/db/client'
import { applications } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigPins } from '@/features/config/bindings'
import { getVersion } from '@/features/config/store'
import type { FieldValue, ProjectFacts } from '@/features/forms/validateSubmission'
import type { HoldStatus } from '@/features/lifecycle/holds/holdStatus'
import type { MovePurpose } from '@/features/lifecycle/purposes'
import type { LocalOptionValues } from '@/features/packs/schema'
import type { StateCategory } from '@/features/packs/schema/stateCategories'
import type { CivilDate } from '@/types/civilDate'
import { withStageFact } from './stageFacts'

export interface ApplicationContext {
  id: string
  number: string
  projectId: string
  state: string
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
  recordedEntry: MovePurpose | null
  suspended: boolean
  hold: HoldStatus | null
}

export async function loadApplicationContext(
  db: DbOrTx,
  applicationId: string,
  signal: AbortSignal,
): Promise<ApplicationContext | null> {
  signal.throwIfAborted()
  const [found] = await db.select().from(applications).where(eq(applications.id, applicationId))
  if (found === undefined) return null
  const row = await withStageFact(db, found)
  const pins = row.configPins as ConfigPins
  const type = await getVersion(db, pins.applicationType, signal)
  if (type === null) return null
  return {
    id: row.id,
    number: row.number,
    projectId: row.projectId,
    state: row.state,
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
    recordedEntry: row.recordedEntry,
    suspended: row.suspended,
    hold: row.hold,
  }
}
