import { TextField } from '@/components/staff/fields'

const COUNTS: readonly (readonly [string, string])[] = [
  ['votesFor', 'Votes for'],
  ['votesAgainst', 'Votes against'],
  ['votesAbstain', 'Abstentions'],
  ['votesRecused', 'Recusals'],
]

export function AppealVoteFields() {
  return (
    <fieldset className="flex flex-col gap-4">
      <legend>Board vote</legend>
      <p className="text-sm">Enter the counts when this step is a counted board vote.</p>
      {COUNTS.map(([name, label]) => (
        <TextField key={name} label={label} name={name} type="number" min={0} inputMode="numeric" />
      ))}
    </fieldset>
  )
}
