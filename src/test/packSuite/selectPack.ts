import { expect, vi } from 'vitest'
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

export async function gatesOfSelectedPack(
  suite: SuitePack,
): Promise<{ expected: string[]; registered: string[] }> {
  const { packGateLines } = await import('@/test/packSuite/packGates')
  return packGateLines(suite.pack)
}

export async function expectGatesOfSelectedPack(suite: SuitePack): Promise<void> {
  const gates = await gatesOfSelectedPack(suite)
  expect(gates.registered).toEqual(gates.expected)
}
