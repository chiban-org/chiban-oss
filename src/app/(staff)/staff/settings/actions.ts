'use server'

import { redirect } from 'next/navigation'
import { discardDraft } from '@/features/config/discard'
import { isSingletonKind } from '@/features/config/kinds'
import { newItemKey } from '@/features/config/newItemKey'
import { publishSavedDraft, rollbackConfig } from '@/features/config/publish'
import { fieldErrorsFor } from '@/features/config/publishErrors'
import { retireTownRule } from '@/features/config/retireTownRule'
import { EFFECTIVE_ON_FIELD } from '@/features/config/settingKinds'
import { listKeysOfKind } from '@/features/config/settingsViews'
import { skeletonBodyFor } from '@/features/config/skeletons'
import { saveDraft } from '@/features/config/store'
import { isLockedConfigKind } from '@/features/demo/demoMode'
import { optionalCivilDate } from '@/features/input/schemas'
import { type ActionResult, DEMO_REFUSED, errorCopy } from '@/server/actionRunner'
import { refuseField, runStaffForm } from '@/server/formInput'
import { refusedDraft } from './draftRefusal'
import { DISCARD_FORM, DRAFT_FORM, ROLLBACK_FORM, START_DRAFT_FORM } from './forms'

const DRAFT_CHANGED =
  'Someone else changed this draft while you were editing it. Reload the page to see their changes, then try again.'

const PUBLISH_FORM = DRAFT_FORM.extend({
  [EFFECTIVE_ON_FIELD]: optionalCivilDate('the date it takes effect'),
})

export async function saveDraftAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, DRAFT_FORM, async ({ db, actor, signal }, input) => {
    if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
    const saved = await saveDraft(db, actor, input, signal)
    return saved.ok ? { ok: true, message: 'Draft saved.' } : refusedDraft(saved.error)
  })
}

export async function discardDraftAction(formData: FormData): Promise<ActionResult> {
  const outcome: { emptied: string | null } = { emptied: null }
  const result = await runStaffForm(
    formData,
    DISCARD_FORM,
    async ({ db, actor, signal }, input) => {
      if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
      const discarded = await discardDraft(db, actor, input, signal)
      if (!discarded.ok) {
        return {
          ok: false,
          error:
            discarded.error === 'forbidden'
              ? errorCopy('forbidden')
              : 'There is no draft to discard.',
        }
      }
      if (discarded.value.remaining === 0 && !isSingletonKind(input.kind)) {
        outcome.emptied = input.kind
      }
      return { ok: true, message: 'Draft discarded.' }
    },
  )
  if (result.ok && outcome.emptied !== null) redirect(`/staff/settings/${outcome.emptied}`)
  return result
}

export async function publishAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, PUBLISH_FORM, async ({ db, actor, signal }, input) => {
    if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
    const saved = await saveDraft(db, actor, input, signal)
    if (!saved.ok) return refusedDraft(saved.error)
    const published = await publishSavedDraft(
      db,
      actor,
      { ...saved.value, effectiveOn: input.effectiveOn ?? undefined },
      signal,
    )
    if (published.ok)
      return { ok: true, message: `Put version ${published.value.version} into use.` }
    if (published.error === 'draft_changed') return { ok: false, error: DRAFT_CHANGED }
    return {
      ok: false,
      error: 'This version cannot be put into use yet.',
      fieldErrors: fieldErrorsFor(published.error),
    }
  })
}

export async function rollbackAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, ROLLBACK_FORM, async ({ db, actor, signal }, input) => {
    if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
    const result = await rollbackConfig(db, actor, input, signal)
    if (result.ok) {
      return {
        ok: true,
        message: `Rolled back to version ${input.toVersion} as version ${result.value.version}.`,
      }
    }
    if (typeof result.error === 'string') return { ok: false, error: errorCopy(result.error) }
    return {
      ok: false,
      error: 'That version cannot be restored.',
      fieldErrors: fieldErrorsFor(result.error),
    }
  })
}

export async function retireTownRuleAction(formData: FormData): Promise<ActionResult> {
  return await runStaffForm(formData, DISCARD_FORM, async ({ db, actor, signal }, input) => {
    if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
    if (input.kind !== 'town_rule_setting') return { ok: false, error: errorCopy('forbidden') }
    const retired = await retireTownRule(db, actor, input.key, signal)
    if (retired.ok) return { ok: true, message: 'Chiban uses the starting value again.' }
    return {
      ok: false,
      error:
        retired.error === 'forbidden'
          ? errorCopy('forbidden')
          : 'The town has no value in use for this rule.',
    }
  })
}

export async function startDraftAction(formData: FormData): Promise<ActionResult> {
  const outcome: { kind: string; key: string } = { kind: '', key: '' }
  const result = await runStaffForm(formData, START_DRAFT_FORM, async (ctx, input) => {
    const { db, actor, signal } = ctx
    if (isLockedConfigKind(input.kind)) return DEMO_REFUSED
    const taken = new Set((await listKeysOfKind(db, input.kind, signal)).map((row) => row.key))
    let key: string
    if (input.kind === 'town_rule_setting') {
      if (input.key === null) return refuseField('key', 'Choose a rule.')
      key = input.key
      if (taken.has(key)) return { ok: true, message: 'This rule is already set.' }
    } else {
      const chosen = newItemKey(input.label ?? '', input.key ?? '', taken)
      if (!chosen.ok) return refuseField(chosen.field, chosen.message)
      key = chosen.key
    }
    const body = await skeletonBodyFor(db, input.kind, key, input.label ?? key)
    const saved = await saveDraft(db, actor, { kind: input.kind, key, body }, signal)
    if (!saved.ok) return refusedDraft(saved.error)
    outcome.kind = input.kind
    outcome.key = key
    return { ok: true, message: 'Draft created.' }
  })
  if (result.ok && outcome.kind !== '') {
    redirect(`/staff/settings/${outcome.kind}/${encodeURIComponent(outcome.key)}`)
  }
  return result
}
