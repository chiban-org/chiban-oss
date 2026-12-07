import { areaAllows } from '@/features/areas/intakeArea'
import { areaKindOf } from '@/features/areas/parcelAreas'
import type { AreaKind, PackManifest } from '@/features/packs/schema'
import { authorityRows } from '@/features/slots/authorityForm'
import { XX_ETJ } from '@/test/packs/xx/areas'
import { XX_PLAT_SLOTS } from '@/test/packs/xx/slots'
import { manifestWith, readLoaded } from './manifestSites'
import { type FieldProbe, probe } from './probe'

type Observe = (manifest: PackManifest) => unknown

const PLAT = XX_PLAT_SLOTS.manifest
const CLASSIFICATION = 'xx.plat'

const AREA: AreaKind = {
  ...((PLAT.areaKinds ?? []).find((a) => a.key === XX_ETJ) as AreaKind),
  classifications: [CLASSIFICATION],
}

const manifestOf = (area: AreaKind): PackManifest =>
  manifestWith(
    { areaKinds: (PLAT.areaKinds ?? []).map((a) => (a.key === XX_ETJ ? area : a)) },
    PLAT,
  )

function areaProbe(mutate: (area: AreaKind) => AreaKind, observe: Observe): FieldProbe {
  return probe<AreaKind>({
    base: () => AREA,
    mutate,
    observe: (area) => observe(manifestOf(area)),
  })
}

const rows: Observe = (manifest) =>
  readLoaded(manifest, () => authorityRows().map((r) => [r.name, r.area?.label]))

const allowed: Observe = (manifest) =>
  readLoaded(manifest, () => areaAllows(areaKindOf(XX_ETJ), CLASSIFICATION))

export function areaKindProbes(): Record<string, FieldProbe> {
  return {
    'area_kind.key': areaProbe((a) => ({ ...a, key: 'xx.renamed_area' }), rows),
    'area_kind.label': areaProbe((a) => ({ ...a, label: 'Renamed area' }), rows),
    'area_kind.slots': areaProbe((a) => ({ ...a, slots: ['xx.nope'] }), rows),
    'area_kind.caseKinds': areaProbe((a) => ({ ...a, caseKinds: ['appeal'] }), allowed),
    'area_kind.classifications': areaProbe(
      (a) => ({ ...a, classifications: ['xx.other'] }),
      allowed,
    ),
  }
}
