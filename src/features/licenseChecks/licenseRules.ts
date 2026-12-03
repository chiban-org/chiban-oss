import type { LicenseResult } from '@/db/schema/licenseChecks'
import { LICENSE_FIELD } from '@/features/forms/formReferences'
import type { GateOutcome } from '@/features/gates/registry'
import { packRoles } from '@/features/packs/roles'

export const LICENSE_GATE_KEY = 'trade.state_license_active'
export const LICENSE_CONDITION_CODE = 'LICENSE'

export const LICENSE_RESULT_LABELS: Readonly<Record<LicenseResult, string>> = {
  active: 'Active',
  not_found: 'Not found',
  expired: 'Expired',
  inactive: 'Inactive',
}

export interface LicenseCheckFacts {
  result: LicenseResult
  licenseNumber: string
  licenseType?: string
  note: string | null
}

export function licenseCheckApplies(input: {
  classification: string | null | undefined
  values: Readonly<Record<string, unknown>>
}): boolean {
  const trade = packRoles().classifications.tradePermit
  return trade !== null && input.classification === trade && input.values.work_by !== 'owner'
}

export function failedCheckReason(check: LicenseCheckFacts): string {
  const found = `The latest state license check found license ${check.licenseNumber} ${LICENSE_RESULT_LABELS[check.result].toLowerCase()}.`
  const note = check.note?.trim() ?? ''
  return note === '' ? found : `${found} ${note.replace(/\.+$/, '')}.`
}

export function applicationLicenseNumber(values: Readonly<Record<string, unknown>>): string | null {
  const value = new Map(Object.entries(values)).get(LICENSE_FIELD)
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function normalized(licenseNumber: string): string {
  return licenseNumber.replace(/\s+/g, '').toUpperCase()
}

export function namesSameLicense(checked: string, named: string | null): boolean {
  return named === null || normalized(checked) === normalized(named)
}

function acceptedTypeOutcome(
  latest: LicenseCheckFacts,
  acceptedTypes: readonly string[] | undefined,
): GateOutcome {
  if (acceptedTypes === undefined || acceptedTypes.length === 0) return { status: 'pass' }
  if (acceptedTypes.includes(latest.licenseType ?? '')) return { status: 'pass' }
  return {
    status: 'blocked',
    reason: `The latest state license check recorded license type ${latest.licenseType ?? 'not stated'}. This permit needs one of: ${acceptedTypes.join(', ')}.`,
  }
}

export function licenseGateOutcome(
  latest: LicenseCheckFacts | null,
  named: string | null,
  acceptedTypes?: readonly string[],
): GateOutcome {
  if (latest === null) return { status: 'blocked', reason: 'No state license check is recorded.' }
  if (latest.result !== 'active') return { status: 'blocked', reason: failedCheckReason(latest) }
  if (namesSameLicense(latest.licenseNumber, named))
    return acceptedTypeOutcome(latest, acceptedTypes)
  return {
    status: 'blocked',
    reason: `The latest state license check was for license ${latest.licenseNumber}, but the application now names ${named ?? ''}.`,
  }
}
