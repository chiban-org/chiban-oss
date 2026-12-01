import { functionBoardAbbrev } from '@/features/packs/vocabulary'

export const DEMO_DOMAIN = 'alderpond.example'

export function appealsMemberLocal(): string {
  return `${functionBoardAbbrev('appeals')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')}.member`
}
