import { z } from 'zod'

export const LICENSE_TRADES = [
  'electrical',
  'plumbing',
  'fuelGas',
  'oilHeating',
  'manufacturedHousing',
] as const
export type LicenseTrade = (typeof LICENSE_TRADES)[number]

export const LicenseTypeGroupSchema = z.object({
  trade: z.enum(LICENSE_TRADES),
  label: z.string().min(1),
  source: z.string().url(),
  licenses: z.array(z.string().min(1)).readonly(),
  gateAcceptedLicenses: z.array(z.string().min(1)).readonly().optional(),
})
export type LicenseTypeGroup = z.infer<typeof LicenseTypeGroupSchema>

export const LicenseLookupSchema = z.object({
  label: z.string().min(1),
  url: z.string().url(),
})
export type LicenseLookup = z.infer<typeof LicenseLookupSchema>
