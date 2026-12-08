export interface ParticipatedCondition {
  fact: 'participated'
  who: 'appellant'
  in: 'parent'
}

export function participatedText(_cond: ParticipatedCondition): string {
  return "the appellant took part in the parent case's hearing or comment period"
}
