import type { Tx } from '@/db/client'
import { loadApplicationContext } from '@/features/applications/context'
import { pinAreaAtFiling } from '@/features/areas/pinArea'
import type { AnyActor } from '@/features/audit/actorRef'
import { pinScopedSettings } from '@/features/clocks/typeScopedSetting'
import { assessFees } from '@/features/fees/assess'
import type { CaseRef } from '@/features/lifecycle/caseRef'
import { linkToProjectCase } from '@/features/lifecycle/links/projectMembership'
import { linkToTownCases } from '@/features/lifecycle/links/townMembership'
import { loadPack } from '@/features/packs/loadPack'
import { pinSlotsAtFiling } from '@/features/slots/pinSlots'
import { pinVestingAtFiling } from '@/features/vesting/pinSettings'
import type { CivilDate } from '@/types/civilDate'
import { err, ok, type Result } from '@/types/result'
import type { OpenError } from './registry'

export async function openApplication(
  tx: Tx,
  ref: CaseRef,
  input: { onDate: CivilDate; actor: AnyActor },
  signal: AbortSignal,
): Promise<Result<void, OpenError>> {
  const app = await loadApplicationContext(tx, ref.id, signal)
  if (app === null) return ok(undefined)
  if (app.typeBody.payTiming === 'at_intake') {
    const assessed = await assessFees(
      tx,
      app.id,
      'at_intake',
      input.actor,
      signal,
      undefined,
      input.onDate,
    )
    if (!assessed.ok) return err('fees_incomplete')
  }
  await pinScopedSettings(tx, app, loadPack(), signal)
  const area = await pinAreaAtFiling(tx, ref, input.onDate, signal)
  if (!area.ok) return area
  await pinSlotsAtFiling(tx, ref, input.onDate, signal)
  await linkToProjectCase(tx, ref, input.onDate, signal)
  await linkToTownCases(tx, ref, input.onDate, signal)
  await pinVestingAtFiling(tx, ref, input.onDate, signal)
  return ok(undefined)
}
