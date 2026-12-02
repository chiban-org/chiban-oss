import { perPack } from '@/test/packSuite/perPack'

export type PendingScenario = 'notices' | 'decisions' | 'enforcement' | 'runOut'

export const PENDING_SCENARIOS = perPack<readonly PendingScenario[]>('PENDING_SCENARIOS', [
  ['nh', []],
  ['me', []],
  ['xx', []],
  ['ky', ['enforcement']],
])
