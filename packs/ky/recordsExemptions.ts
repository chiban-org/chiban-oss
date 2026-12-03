import type { RtkExemption } from '@/features/packs/schema'
import { KY_STATUTE_IDS, krs } from './urls'

const PARAGRAPHS: ReadonlyArray<readonly [string, string]> = [
  ['a', 'Personal information whose disclosure would be a clearly unwarranted invasion of privacy'],
  ['b', 'Records confidentially disclosed for scientific research'],
  ['c', 'Confidential or proprietary business records disclosed to the agency'],
  ['d', 'Records on a prospective business location not yet publicly disclosed'],
  ['e', 'Examination and audit criteria for the regulation of financial institutions'],
  ['f', 'Real estate appraisals and estimates for property not yet acquired'],
  ['g', 'Test questions, scoring keys and other examination data'],
  ['h', 'Law enforcement and administrative adjudication investigation records'],
  ['i', 'Preliminary drafts, notes and correspondence with private individuals'],
  ['j', 'Preliminary recommendations and preliminary memoranda'],
  ['k', 'Records whose disclosure federal law or regulation or state law prohibits'],
  ['l', 'Records made confidential by an enactment of the General Assembly'],
  ['m', 'Records that would expose a vulnerability to a terrorist act'],
  ['n', 'Donated historic, literary, artistic or commemorative records'],
  ['o', 'Procurement records before award or cancellation'],
  ['p', 'Department of Public Advocacy client and case files'],
  ['q', 'Photographs or videos depicting a death, killing, rape or sexual assault'],
  ['r', 'Law enforcement wellness program records'],
  ['s', 'Communications of a purely personal nature unrelated to government'],
]

export const KY_ORA_EXEMPTIONS: RtkExemption[] = PARAGRAPHS.map(([paragraph, label]) => ({
  key: `ky.ora.61_878_1.${paragraph}`,
  paragraph,
  label,
  citation: { label: `KRS 61.878(1)(${paragraph})`, url: krs(KY_STATUTE_IDS.krs61878) },
}))
