import { AppError, ErrorIds } from '@/constants/errorIds'
import type { StatePack } from '@/features/packs/schema/statePack'
import type { PackCode } from './packCode'
import type { PackSourceInput } from './sourceSchema'
import { ruleRef } from './statePackFrom'

function keyOf<T>(table: Readonly<Record<string, T>>, value: T, member: string): string {
  const found = Object.entries(table).find(([, candidate]) => candidate === value)
  if (found === undefined) {
    throw new AppError(ErrorIds.PACK_INVALID, 'The jurisdiction pack failed its schema', {
      issues: [`${member}: the function is not in the pack code`],
    })
  }
  return found[0]
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

export function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => withoutUndefined(item)) as T
  if (!isPlainObject(value)) return value
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => [k, withoutUndefined(v)]),
  ) as T
}

function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((key, i) => key === b[i])
}

export function sourceOf(
  pack: StatePack,
  code: PackCode,
  defaultLicenseTypes: Readonly<Record<string, string>>,
): PackSourceInput {
  const {
    classificationKeys,
    defaultLicenseType: _defaultLicenseType,
    holidays,
    ruleAreas,
    ruleTransitions,
    starters,
    ...rest
  } = pack
  const manifestKeys = pack.manifest.classifications.map((c) => c.key)
  const source: PackSourceInput = {
    ...rest,
    starters: [...starters],
    ...(sameOrder(classificationKeys, manifestKeys)
      ? {}
      : { classificationKeys: [...classificationKeys] }),
    holidays: keyOf(code.holidays, holidays, 'holidays'),
    defaultLicenseTypes: { ...defaultLicenseTypes },
    ruleTransitions: ruleTransitions.map(({ remediation, ...t }, i) =>
      remediation === undefined
        ? t
        : {
            ...t,
            remediation: keyOf(code.remediations, remediation, `ruleTransitions.${i}.remediation`),
          },
    ),
    ruleAreas: ruleAreas.map((area) => ({ title: area.title, rules: area.rules.map(ruleRef) })),
  }
  return withoutUndefined(source)
}
