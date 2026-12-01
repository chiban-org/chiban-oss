import { vi } from 'vitest'
import type { SuitePack } from '@/test/packSuite/suitePacks'

export async function selectSuitePack(suite: SuitePack): Promise<void> {
  vi.resetModules()
  const { setActivePackForTest } = await import('@/features/packs/registry')
  setActivePackForTest(suite.pack)
}

export async function releaseSuitePack(): Promise<void> {
  const { setActivePackForTest } = await import('@/features/packs/registry')
  setActivePackForTest(null)
}
