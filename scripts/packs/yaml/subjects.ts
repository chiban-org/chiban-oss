import type { TreePath } from './positions'

type Groups = readonly string[]
type Finder = (groups: Groups, tree: unknown) => TreePath | null
type Subject = { pattern: RegExp; find: Finder }

const M = 'manifest'
const RULES = [M, 'rules'] as const
const LIFECYCLES = [M, 'lifecycles'] as const
const DISCLOSURE = [M, 'disclosure'] as const

function child(value: unknown, segment: string | number): unknown {
  if (typeof segment === 'number')
    return Array.isArray(value) ? (value as unknown[]).at(segment) : undefined
  if (typeof value !== 'object' || value === null) return undefined
  return Object.getOwnPropertyDescriptor(value, segment)?.value as unknown
}

function listAt(tree: unknown, path: TreePath): readonly unknown[] {
  const value = path.reduce<unknown>((node, segment) => child(node, segment), tree)
  return Array.isArray(value) ? (value as unknown[]) : []
}

function nthIndex(
  list: readonly unknown[],
  match: (item: unknown) => boolean,
  nth: number,
): number | null {
  let seen = 0
  for (const [i, item] of list.entries()) {
    if (!match(item)) continue
    if (seen === nth) return i
    seen += 1
  }
  return null
}

function fieldIs(field: string, wanted: string | undefined): (item: unknown) => boolean {
  return (item) => child(item, field) === wanted
}

function versioned(
  key: string | undefined,
  version: string | undefined,
): (item: unknown) => boolean {
  return (item) => child(item, 'key') === key && String(child(item, 'version')) === version
}

function item(listPath: TreePath, field = 'key', nth = 0): Finder {
  return ([key], tree) => {
    const i = nthIndex(listAt(tree, listPath), fieldIs(field, key), nth)
    return i === null ? null : [...listPath, i]
  }
}

function versionedItem(listPath: TreePath, nth: number): Finder {
  return ([key, version], tree) => {
    const i = nthIndex(listAt(tree, listPath), versioned(key, version), nth)
    return i === null ? null : [...listPath, i]
  }
}

const lifecycle = versionedItem(LIFECYCLES, 0)

function lifecyclePart(part: 'transitions' | 'states'): Finder {
  return (groups, tree) => {
    const at = lifecycle(groups, tree)
    if (at === null) return null
    const i = nthIndex(listAt(tree, [...at, part]), fieldIs('key', groups[2]), 0)
    return i === null ? at : [...at, part, i]
  }
}

const INDEX = /^\d+$/

const actionParams: Finder = (groups, tree) => {
  const at = lifecyclePart('transitions')(groups, tree)
  if (at === null || at.at(-2) !== 'transitions') return at
  const inAction = (groups[3] ?? '').split('.').map((s) => (INDEX.test(s) ? Number(s) : s))
  return [...at, 'action', ...inAction]
}

type TransitionMatch = (transition: unknown, detail: string) => boolean

function transitionWhere(match: TransitionMatch): Finder {
  return ([key, detail = ''], tree) => {
    const wanted = (t: unknown) => child(t, 'key') === key && match(t, detail)
    for (const [l, value] of listAt(tree, LIFECYCLES).entries()) {
      const t = nthIndex(listAt(value, ['transitions']), wanted, 0)
      if (t !== null) return [...LIFECYCLES, l, 'transitions', t]
    }
    return null
  }
}

const firstTransition = transitionWhere(() => true)

function listEffectNames(field: 'rule' | 'field'): TransitionMatch {
  return (t, detail) =>
    listAt(t, ['effects']).some(
      (e) => child(e, 'type') === 'start_clocks_from_list' && child(e, field) === detail,
    )
}

const constraint: Finder = (groups, tree) =>
  item([M, 'localOptions', 'constraints'], 'option')(groups, tree) ??
  item([M, 'localOptions', 'options'])(groups, tree)

const appealRouteAt: Finder = ([index], tree) => {
  const i = Number(index)
  return i < listAt(tree, ['appealRoutes']).length ? ['appealRoutes', i] : null
}

function byWord(lists: Readonly<Record<string, string>>, nth: number): Finder {
  const table = new Map(Object.entries(lists))
  return ([word, key], tree) =>
    item([M, table.get(word ?? '') ?? ''], 'key', nth)([key ?? ''], tree)
}

const PHASE_FOUR_LISTS = {
  holdKind: 'holdKinds',
  linkKind: 'linkKinds',
  clockGroup: 'clockGroups',
  vestingKind: 'vestingKinds',
  authoritySlot: 'authoritySlots',
  orderingSlot: 'orderingSlots',
  areaKind: 'areaKinds',
}
const PHASE_SIX_LISTS = {
  Refund: 'refunds',
  'Escrow kind': 'escrowKinds',
  'Extension pool': 'extensionPools',
  'Certificate kind': 'certificateKinds',
  'party kind': 'partyKinds',
  switch: 'switches',
  'lifecycle role': 'lifecycleRoles',
  'code edition': 'codeEditions',
  'agency recipient': 'agencyRecipients',
}
const DUPLICATE_LISTS = {
  event: 'events',
  switch: 'switches',
  'lifecycle role': 'lifecycleRoles',
  'seat class': 'seatClasses',
}

export const SUBJECTS: readonly Subject[] = [
  {
    pattern:
      /^lifecycle ([^\s@]+)@(\d+): transition ([^\s:,]+) action \S+ params are invalid at (\S+)$/,
    find: actionParams,
  },
  {
    pattern: /^lifecycle ([^\s@]+)@(\d+): transition ([^\s:,]+)/,
    find: lifecyclePart('transitions'),
  },
  { pattern: /^Lifecycle ([^\s@]+)@(\d+) move ([^\s:,]+)/, find: lifecyclePart('transitions') },
  { pattern: /^lifecycle ([^\s@]+)@(\d+): state ([^\s:,]+)/, find: lifecyclePart('states') },
  { pattern: /^lifecycle ([^\s@]+)@(\d+)(?::| uses clock )/, find: lifecycle },
  { pattern: /^Lifecycle ([^\s@]+)@(\d+)/, find: lifecycle },
  {
    pattern: /^transition ([^\s:]+): instanceField (\S+) /,
    find: transitionWhere((t, detail) => child(t, 'instanceField') === detail),
  },
  {
    pattern: /^transition ([^\s:]+): start_clocks_from_list names clock ([^\s,]+),/,
    find: transitionWhere(listEffectNames('rule')),
  },
  {
    pattern: /^transition ([^\s:]+): start_clocks_from_list field (\S+) /,
    find: transitionWhere(listEffectNames('field')),
  },
  { pattern: /^transition ([^\s:]+):/, find: firstTransition },
  { pattern: /^classification ([^\s:]+)[: ]/, find: item([M, 'classifications']) },
  {
    pattern:
      /^(holdKind|linkKind|clockGroup|vestingKind|authoritySlot|orderingSlot|areaKind) ([^\s:]+):/,
    find: byWord(PHASE_FOUR_LISTS, 0),
  },
  { pattern: /^appealRoute (\d+): does not parse/, find: appealRouteAt },
  { pattern: /^appealRoute ([^\s:]+):/, find: item(['appealRoutes']) },
  { pattern: /^(?:clock|Clock|rule|gate|citation|proximity) ([^\s:,@]+)/, find: item(RULES) },
  { pattern: /^notice ([^\s:]+):/, find: item(RULES) },
  { pattern: /^(?:event|Derived event) ([^\s:,]+)/, find: item([M, 'events']) },
  { pattern: /^local option ([^\s:,]+)/, find: item([M, 'localOptions', 'options']) },
  { pattern: /^constraint on ([^\s:,]+)/, find: constraint },
  { pattern: /^disclosure: ([^\s:,]+) has two rules/, find: item(DISCLOSURE, 'caseKind', 1) },
  { pattern: /^disclosure ([^\s:,]+)/, find: item(DISCLOSURE, 'caseKind') },
  { pattern: /^Payable kind ([^\s:,]+)/, find: item([M, 'payableKinds'], 'kind') },
  {
    pattern:
      /^(Refund|Escrow kind|Extension pool|Certificate kind|party kind|switch|lifecycle role|code edition|agency recipient) ([^\s:,]+)/,
    find: byWord(PHASE_SIX_LISTS, 0),
  },
  { pattern: /^duplicate rule ([^\s@]+)@(\d+)/, find: versionedItem(RULES, 1) },
  { pattern: /^duplicate lifecycle ([^\s@]+)@(\d+)/, find: versionedItem(LIFECYCLES, 1) },
  {
    pattern: /^duplicate (event|switch|lifecycle role|seat class) ([^\s:,]+)/,
    find: byWord(DUPLICATE_LISTS, 1),
  },
]

export function locateSubject(message: string, tree: unknown): TreePath | null {
  for (const subject of SUBJECTS) {
    const match = subject.pattern.exec(message)
    if (match === null) continue
    const found = subject.find(match.slice(1), tree)
    if (found !== null) return found
  }
  return null
}
