import { functionBoardAbbrev } from '@/features/packs/vocabulary'

export type RestraintIssuer = 'appeals' | 'superior_court'

export function restraintIssuer(issuedBy: RestraintIssuer): string {
  return issuedBy === 'appeals' ? `the ${functionBoardAbbrev('appeals')}` : 'the superior court'
}

export function restraintIssuerOptions(): [RestraintIssuer, string][] {
  return [
    ['appeals', `The ${functionBoardAbbrev('appeals')}`],
    ['superior_court', 'The superior court'],
  ]
}
