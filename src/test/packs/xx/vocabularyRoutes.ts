import type { AppealRoute, Lifecycle, StatePack } from '@/features/packs/schema'
import { NOTICE_RECEIVED_FIELD } from '@/features/packs/schema/appealRoutes'
import { XX_APPEAL_CASES, XX_APPEAL_ROUTES } from './appealLifecycles'
import { XX_PACK } from './index'
import { XX_PERMIT_KEY } from './permitLifecycle'

const ISSUANCE = XX_APPEAL_ROUTES.find((r) => r.key === 'xx.issuance_appeal') as AppealRoute
const NOTICE = XX_PACK.appealRoutes.find((r) => r.key === 'xx.notice_appeal') as AppealRoute

const NOTICE_RECEIVED = {
  key: NOTICE_RECEIVED_FIELD,
  label: 'Date notice received',
  type: 'date' as const,
  required: false,
}

function askingReceipt(lifecycle: Lifecycle): Lifecycle {
  if (lifecycle.key !== ISSUANCE.lifecycle) return lifecycle
  return {
    ...lifecycle,
    transitions: lifecycle.transitions.map((t) =>
      t.key === ISSUANCE.openWith
        ? { ...t, action: { ...t.action, extraFields: [NOTICE_RECEIVED] } }
        : t,
    ),
  }
}

export const XX_ROUTE_FIELDS: StatePack = {
  ...XX_APPEAL_CASES,
  manifest: {
    ...XX_APPEAL_CASES.manifest,
    lifecycles: (XX_APPEAL_CASES.manifest.lifecycles ?? []).map(askingReceipt),
  },
  appealRoutes: [
    ...XX_APPEAL_CASES.appealRoutes.filter((r) => r.key !== ISSUANCE.key),
    {
      ...ISSUANCE,
      body: 'Vellmora board of appeals',
      parentLifecycles: [XX_PERMIT_KEY],
      windowStartsFrom: 'appellant_notice_receipt',
    },
    { ...NOTICE, body: 'Vellmora building code board', findingKinds: ['building_code'] },
  ],
}
