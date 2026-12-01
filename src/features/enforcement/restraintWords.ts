import { functionBoardAbbrev } from '@/features/packs/vocabulary'

export type RestraintIssuer = 'zba' | 'superior_court'

export function restraintIssuer(issuedBy: RestraintIssuer): string {
  return issuedBy === 'zba' ? `the ${functionBoardAbbrev('appeals')}` : 'the superior court'
}

export function restraintIssuerOptions(): [RestraintIssuer, string][] {
  return [
    ['zba', `The ${functionBoardAbbrev('appeals')}`],
    ['superior_court', 'The superior court'],
  ]
}
