import type { Lifecycle, LifecycleTransition, LinkKind, StatePack } from '@/features/packs/schema'
import { XX_CHALLENGE_KEY, XX_HOOK_KEY } from '../hookKeys'
import { XX_HOOK_PACK } from '../hookLifecycle'

export const XX_WRIT_OF = 'xx.writ_of'
export const XX_PLAIN_WRIT_OF = 'xx.plain_writ_of'

export const XX_COURT_ACT_3 = {
  label: 'Vellmora Court Act 3',
  url: 'https://laws.example/vellmora/court-act',
}

const WRIT_LINK_KINDS: LinkKind[] = [
  {
    key: XX_WRIT_OF,
    label: 'Writ',
    from: 'application',
    to: 'application',
    decidesParent: true,
  },
  { key: XX_PLAIN_WRIT_OF, label: 'Plain writ', from: 'application', to: 'application' },
]

export const WRIT_DECIDES: LifecycleTransition = {
  key: 'writ_decides',
  label: 'Decided by writ',
  from: 'open',
  to: 'granted',
  action: { type: 'court_ruling', outcomes: ['granted'] },
  actors: ['court'],
  citation: XX_COURT_ACT_3,
}

const NOTE_FILE: LifecycleTransition = {
  key: 'note_file',
  label: 'Note the file',
  from: ['open', 'granted'],
  action: { type: 'staff_action' },
  actors: ['official'],
}

export const OFFICIAL_DECIDES: LifecycleTransition = {
  key: 'official_decides',
  label: 'Decided by the official on the writ',
  from: 'open',
  to: 'granted',
  action: { type: 'staff_action' },
  actors: ['official'],
  citation: XX_COURT_ACT_3,
}

const GRANT_BY_OFFICIAL: LifecycleTransition = {
  key: 'grant_by_official',
  label: 'Grant the writ as the official',
  from: 'filed',
  to: 'sustained',
  action: { type: 'staff_action' },
  actors: ['official'],
  effects: [{ type: 'decide_parent', link: XX_WRIT_OF, transition: OFFICIAL_DECIDES.key }],
  citation: XX_COURT_ACT_3,
}

function writ(key: string, link: string): LifecycleTransition {
  return {
    key,
    label: 'Grant the writ',
    from: 'filed',
    to: 'sustained',
    action: { type: 'court_ruling', outcomes: ['granted'] },
    actors: ['court'],
    effects: [{ type: 'decide_parent', link, transition: WRIT_DECIDES.key }],
    citation: XX_COURT_ACT_3,
  }
}

function withMoves(l: Lifecycle): Lifecycle {
  if (l.key === XX_HOOK_KEY)
    return { ...l, transitions: [...l.transitions, WRIT_DECIDES, NOTE_FILE, OFFICIAL_DECIDES] }
  if (l.key !== XX_CHALLENGE_KEY) return l
  return {
    ...l,
    transitions: [
      ...l.transitions,
      writ('grant_writ', XX_WRIT_OF),
      writ('grant_plain_writ', XX_PLAIN_WRIT_OF),
      GRANT_BY_OFFICIAL,
    ],
  }
}

export function writPack(parentMove: LifecycleTransition = WRIT_DECIDES): StatePack {
  const m = XX_HOOK_PACK.manifest
  return {
    ...XX_HOOK_PACK,
    manifest: {
      ...m,
      linkKinds: [...(m.linkKinds ?? []), ...WRIT_LINK_KINDS],
      lifecycles: (m.lifecycles ?? []).map((l) => {
        const moved = withMoves(l)
        if (moved.key !== XX_HOOK_KEY) return moved
        return {
          ...moved,
          transitions: moved.transitions.map((t) => (t.key === parentMove.key ? parentMove : t)),
        }
      }),
    },
  }
}

export const XX_WRIT_PACK: StatePack = writPack()
