import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InspectionSettingsBodySchema } from '@/features/inspections/settingsSchema'
import { KY_PACK } from '../index'
import { KY_INSPECTION_SETTINGS_DEFAULT } from './inspectionSettings'

const KY_ROOT = join(__dirname, '..')
const MAINE_IMPORT = ['@packs', 'me'].join('/')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return path.endsWith('.ts') ? [path] : []
  })
}

describe('Kentucky inspection settings', () => {
  it('the pack uses its own default, which passes the schema', () => {
    expect(KY_PACK.inspectionSettingsDefault).toEqual(KY_INSPECTION_SETTINGS_DEFAULT)
    expect(InspectionSettingsBodySchema.safeParse(KY_INSPECTION_SETTINGS_DEFAULT).success).toBe(
      true,
    )
  })

  it('no Kentucky file imports from the Maine pack', () => {
    const offenders = sourceFiles(KY_ROOT).filter((path) =>
      readFileSync(path, 'utf8').includes(MAINE_IMPORT),
    )
    expect(offenders).toEqual([])
  })
})
