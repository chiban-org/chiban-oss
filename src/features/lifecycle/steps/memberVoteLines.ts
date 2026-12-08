export const NON_SEAT_TITLES: readonly string[] = ['alternate', 'clerk']

export const MEMBER_VOTES = ['for', 'against', 'abstain', 'recused'] as const
export type MemberVote = (typeof MEMBER_VOTES)[number]

export interface MemberVoteLine {
  membershipId: string
  vote: MemberVote
}

const LINE = /^(\S+)\s*\|\s*([a-z]+)$/

export function memberVoteLines(text: string): MemberVoteLine[] | null {
  const out: MemberVoteLine[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    const match = LINE.exec(line)
    const membershipId = match?.[1]
    const vote = MEMBER_VOTES.find((v) => v === match?.[2])
    if (membershipId === undefined || vote === undefined) return null
    if (out.some((l) => l.membershipId === membershipId)) return null
    out.push({ membershipId, vote })
  }
  return out
}

export function memberVoteText(lines: readonly MemberVoteLine[]): string {
  return lines.map((l) => `${l.membershipId} | ${l.vote}`).join('\n')
}

const COUNT_KEYS: Readonly<Record<MemberVote, string>> = {
  for: 'votes_for',
  against: 'votes_against',
  abstain: 'votes_abstain',
  recused: 'votes_recused',
}

function tallyMatches(lines: readonly MemberVoteLine[], counts: Record<string, unknown>): boolean {
  return MEMBER_VOTES.every(
    (vote) =>
      lines.filter((l) => l.vote === vote).length ===
      Number(new Map(Object.entries(counts)).get(COUNT_KEYS[vote]) ?? 0),
  )
}

export function seatedVoteProblem(
  text: string,
  counts: Record<string, unknown>,
  excluded: ReadonlyMap<string, string>,
  roster: ReadonlySet<string> | null = null,
): string | null {
  const lines = memberVoteLines(text)
  if (lines === null || lines.length === 0) return 'member_votes_malformed'
  if (!tallyMatches(lines, counts)) return 'votes_inconsistent'
  if (roster !== null && lines.some((l) => !roster.has(l.membershipId))) {
    return 'member_not_seated'
  }
  const barred = lines.find((l) => l.vote !== 'recused' && excluded.has(l.membershipId))
  return barred === undefined ? null : (excluded.get(barred.membershipId) ?? null)
}

export function withoutExcludedSeats(
  payload: Record<string, unknown>,
  excludedCount: number,
  excludedRecusals: number,
): Record<string, unknown> {
  if (excludedCount === 0) return payload
  return {
    ...payload,
    ...(typeof payload.body_size === 'number'
      ? { body_size: payload.body_size - excludedCount }
      : {}),
    votes_recused: Number(payload.votes_recused ?? 0) - excludedRecusals,
  }
}
