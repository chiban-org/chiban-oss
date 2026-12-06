import { eq } from 'drizzle-orm'
import type { Db } from '@/db/client'
import { users } from '@/db/schema'
import type { LicenseResult } from '@/db/schema/licenseChecks'
import { loadApplicationContext } from '@/features/applications/context'
import type { Actor } from '@/features/auth/actor'
import { mayActOnClassification } from '@/features/authz/classificationScope'
import { defaultLicenseType } from '@/features/licenseChecks/packLicenses'
import { isTerminalCategory } from '@/features/lifecycle/runner/categories'
import { hasFullRecordAccess } from '@/features/projects/access'
import { townTimeZone } from '@/features/town/timeZone'
import { formatInstant } from '@/lib/formatDate'
import { latestLicenseCheck } from './latestLicenseCheck'
import {
  applicationLicenseNumber,
  LICENSE_RESULT_LABELS,
  licenseCheckApplies,
} from './licenseRules'

export interface LatestLicenseCheck {
  result: LicenseResult
  resultLabel: string
  licenseNumber: string
  licenseType: string
  note: string | null
  checkedBy: string
  checkedOn: string
}

export interface LicenseCheckPanelData {
  applicationId: string
  enteredNumber: string | null
  defaultType: string
  latest: LatestLicenseCheck | null
  canRecord: boolean
}

async function describeLatest(
  db: Db,
  applicationId: string,
  signal: AbortSignal,
): Promise<LatestLicenseCheck | null> {
  const row = await latestLicenseCheck(db, applicationId)
  if (row === null) return null
  const [[checker], zone] = await Promise.all([
    db.select({ name: users.displayName }).from(users).where(eq(users.id, row.checkedBy)),
    townTimeZone(db, signal),
  ])
  return {
    result: row.result,
    resultLabel: LICENSE_RESULT_LABELS[row.result],
    licenseNumber: row.licenseNumber,
    licenseType: row.licenseType,
    note: row.note,
    checkedBy: checker?.name ?? 'a staff member no longer listed',
    checkedOn: formatInstant(row.checkedAt, zone),
  }
}

export async function loadLicenseCheckPanel(
  db: Db,
  actor: Actor,
  applicationId: string,
  signal: AbortSignal,
): Promise<LicenseCheckPanelData | null> {
  signal.throwIfAborted()
  if (!hasFullRecordAccess(actor)) return null
  const app = await loadApplicationContext(db, applicationId, signal)
  if (app === null) return null
  if (!licenseCheckApplies({ classification: app.typeBody.classification, values: app.values })) {
    return null
  }
  const [latest, issues] = await Promise.all([
    describeLatest(db, applicationId, signal),
    mayActOnClassification(db, actor, 'permit.issue', app.typeBody.classification, signal),
  ])
  return {
    applicationId,
    enteredNumber: applicationLicenseNumber(app.values),
    defaultType: defaultLicenseType(app.typeBody.key) ?? '',
    latest,
    canRecord: issues && !isTerminalCategory(app.stateCategory),
  }
}
