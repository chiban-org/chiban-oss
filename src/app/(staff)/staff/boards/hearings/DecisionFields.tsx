import { AreaField, SelectField, TextField } from '@/components/staff/fields'
import type { SignificanceQuestion } from '@/features/decisions/significance'
import type { BoardVoteChoices } from '@/features/decisions/voteChoices'
import { LastApprovalCheck } from './LastApprovalCheck'
import { SignificanceSelect } from './SignificanceSelect'

const OUTCOMES: [string, string][] = [
  ['approved', 'Approved'],
  ['approved_with_conditions', 'Approved with conditions'],
  ['denied', 'Denied'],
]
const NO_MAJORITY: [string, string] = ['no_majority', 'No majority']

const CONDITIONS_HINT = 'One per line. Start a line with Before issuance: if it must be met first.'

function conditionsHint(vote: BoardVoteChoices | undefined): string {
  const directed = vote?.directedConditions ?? []
  if (directed.length === 0) return CONDITIONS_HINT
  return `${CONDITIONS_HINT} The linked decision sets these conditions, which this vote must adopt: ${directed.join(' ')}`
}

function outcomeHint(vote: BoardVoteChoices | undefined): string | undefined {
  if (vote?.votesNeeded === undefined || vote.votesNeeded === null) return undefined
  return `This vote needs ${vote.votesNeeded}.`
}

function votesHint(seated: string[]): string {
  const roster =
    seated.length === 0
      ? 'No members are seated on this board. Add them on the board members page first.'
      : `Seated members: ${seated.join(', ')}.`
  return `One member per line, for example: ${seated[0] ?? 'Avery Stone'}: for. Use for, against, abstain, or recused. ${roster}`
}

export function DecisionFields({
  seated,
  today,
  defaultVotedOn,
  minVotedOn,
  offerFinalApproval = false,
  significance = null,
  vote,
}: {
  seated: string[]
  today: string
  defaultVotedOn?: string
  minVotedOn?: string
  offerFinalApproval?: boolean
  significance?: SignificanceQuestion | null
  vote?: BoardVoteChoices
}) {
  return (
    <>
      <TextField
        label="Date of the vote"
        name="votedOn"
        type="date"
        defaultValue={defaultVotedOn}
        min={minVotedOn}
        max={today}
        required
      />
      <SelectField
        label="Outcome"
        name="outcome"
        options={vote?.noMajority === true ? [...OUTCOMES, NO_MAJORITY] : OUTCOMES}
        hint={outcomeHint(vote)}
      />
      <TextField label="Motion" name="motion" required />
      <AreaField label="How each member voted" name="votes" required hint={votesHint(seated)} />
      <AreaField label="Findings of fact" name="findings" required />
      <AreaField label="Conditions" name="conditions" hint={conditionsHint(vote)} />
      <AreaField label="Reasons for disapproval" name="reasons" hint="Required when denied." />
      <SignificanceSelect question={significance} />
      <LastApprovalCheck offered={offerFinalApproval} />
    </>
  )
}
