import type { AbutterParams } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from '../urls'

export const KY_ABUTTER_PARAMS: AbutterParams = {
  key: 'ky.abutters.touching.v1',
  version: 1,
  citation: { label: 'KRS 100.212(2)', url: krs(KY_STATUTE_IDS.krs100212) },
  captureRadiusFt: null,
  adjacencyToleranceFt: 1,
  simplifyToleranceFt: 2,
  cornerTurnDeg: 30,
  areaFrontageToleranceFt: 5,
  parallelToleranceDeg: 45,
  onFeatureToleranceFt: 0.5,
  maxCrossingFt: 300,
  alongDepthFt: 5,
  tolerancesLabel: 'Engineering tolerances chosen by Chiban.',
}
