import { type StateCategory, TERMINAL_CATEGORIES } from '@/features/packs/schema/lifecycle'

const TERMINAL: readonly StateCategory[] = TERMINAL_CATEGORIES

export function isTerminalCategory(category: StateCategory): boolean {
  return TERMINAL.includes(category)
}
