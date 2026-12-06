import { and, eq } from 'drizzle-orm'
import type { Tx } from '@/db/client'
import { configVersions } from '@/db/schema'
import type { ApplicationTypeBody } from '@/features/applications/applicationTypeSchema'
import type { ConfigIssue } from '@/features/config/kinds'
import { lifecycleForClassification } from '@/features/lifecycle/pinnedLifecycle'
import type { LocalOptionsBody } from '@/features/localOptions/schema'
import { loadPack } from '@/features/packs/loadPack'
import { switchDefaultsOf } from '@/features/workflow/lifecycleSwitches'
import { validateWorkflow } from '@/features/workflow/validateWorkflow'

function unfitIssue(body: ApplicationTypeBody): ConfigIssue {
  return {
    path: 'facts',
    message: `The ${body.label} application type does not fit the procedure this choice selects. Change that type first, or it will stop taking applications.`,
  }
}

export async function typesUnfitForFacts(
  tx: Tx,
  facts: LocalOptionsBody['facts'],
  signal: AbortSignal,
): Promise<ConfigIssue[]> {
  signal.throwIfAborted()
  const pack = loadPack()
  const published = await tx
    .select({ body: configVersions.body })
    .from(configVersions)
    .where(and(eq(configVersions.kind, 'application_type'), eq(configVersions.status, 'published')))
  const issues: ConfigIssue[] = []
  for (const row of published) {
    const body = row.body as ApplicationTypeBody
    const classification = pack.classifications.find((c) => c.key === body.classification)
    if (classification === undefined) continue
    const lifecycle = lifecycleForClassification(pack, classification.key, facts)
    if (lifecycle === null) continue
    const found = validateWorkflow(body.workflow, classification, lifecycle, switchDefaultsOf(pack))
    if (found.length > 0) issues.push(unfitIssue(body))
  }
  return issues
}
