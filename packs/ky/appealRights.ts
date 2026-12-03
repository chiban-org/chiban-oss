const PARTIES = 'the owner of the property and the applicants must be made parties'

function rights(window: string, party: string, subsection: string): string {
  return `Anyone who owns real property in the same zone as the property may appeal this decision to the Circuit Court of the county where the property lies within 30 days after ${window}. ${party}, ${PARTIES} (KRS 100.347(${subsection}), (4), (5)).`
}

export const KY_APPEAL_RIGHTS = {
  board: rights("the board's vote", 'The Board of Adjustment', '1'),
  commission: rights("the Planning Commission's vote", 'The Planning Commission', '2'),
  legislative: rights("the legislative body's final action", 'The legislative body', '3'),
} as const
