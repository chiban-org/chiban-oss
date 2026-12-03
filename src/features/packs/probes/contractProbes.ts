import { packById } from '@/features/packs/registry'
import {
  type AgencyRecipient,
  type BoardType,
  type Determination,
  type PackManifest,
  PackManifestSchema,
} from '@/features/packs/schema'
import { XX_PACK_MANIFEST } from '@/test/packs/xx/manifest'
import { type FieldProbe, probe } from './probe'

const DETERMINATION_KEY = 'xx.wetland_buffer'
const AGENCY_KEY = 'water_office'
const TREE_COUNCIL = 'tree_council'

const observeDeclarations = (manifest: PackManifest): unknown => {
  const parsed = PackManifestSchema.safeParse(manifest)
  return parsed.success
    ? {
        determinations: parsed.data.determinations,
        agencyRecipients: parsed.data.agencyRecipients,
        boardTypes: parsed.data.boardTypes,
        proximityRules: parsed.data.rules.filter((r) => r.kind === 'proximity'),
      }
    : parsed.error.issues.map((i) => i.message)
}

const manifestProbe = (mutate: (manifest: PackManifest) => PackManifest): FieldProbe =>
  probe<PackManifest>({
    base: () => XX_PACK_MANIFEST,
    mutate,
    observe: (manifest) => observeDeclarations(manifest),
  })

const mapDetermination = (change: (d: Determination) => Determination) =>
  manifestProbe((m) => ({
    ...m,
    determinations: m.determinations.map((d) => (d.key === DETERMINATION_KEY ? change(d) : d)),
  }))

const mapAnswers = (change: (answers: Determination['answers']) => Determination['answers']) =>
  mapDetermination((d) => ({ ...d, answers: change(d.answers) }))

const mapAnswer = (field: keyof Determination['answers'][number], value: string) =>
  mapAnswers((answers) => answers.map((a, i) => (i === 0 ? { ...a, [field]: value } : a)))

const mapAgency = (change: (a: AgencyRecipient) => AgencyRecipient) =>
  manifestProbe((m) => ({
    ...m,
    agencyRecipients: m.agencyRecipients.map((a) => (a.key === AGENCY_KEY ? change(a) : a)),
  }))

const mapBoardType = (change: (b: BoardType) => BoardType) =>
  manifestProbe((m) => ({
    ...m,
    boardTypes: m.boardTypes.map((b) => (b.key === TREE_COUNCIL ? change(b) : b)),
  }))

const proximityProbe = (determinationKey: string): FieldProbe =>
  probe<PackManifest>({
    base: () => packById('nh').manifest,
    mutate: (m) => ({
      ...m,
      rules: m.rules.map((r) => (r.kind === 'proximity' ? { ...r, determinationKey } : r)),
    }),
    observe: (manifest) => observeDeclarations(manifest),
  })

export function contractProbes(): Record<string, FieldProbe> {
  return {
    'proximity.determinationKey': proximityProbe('nh.regional_impact'),
    'determination.key': mapDetermination((d) => ({ ...d, key: 'xx.wetland_renamed' })),
    'determination.label': mapDetermination((d) => ({ ...d, label: 'Wetland setback' })),
    'determination.recordPrompt': mapDetermination((d) => ({ ...d, recordPrompt: null })),
    'determination.recordedMessage': mapDetermination((d) => ({
      ...d,
      recordedMessage: 'Setback recorded.',
    })),
    'determination.missingText': mapDetermination((d) => ({
      ...d,
      missingText: 'The setback has not been recorded.',
    })),
    'determination.activityPhrase': mapDetermination((d) => ({
      ...d,
      activityPhrase: 'Recorded the setback',
    })),
    'determination.citation.label': mapDetermination((d) => ({
      ...d,
      citation: { ...d.citation, label: 'Vellmora Land Act 15' },
    })),
    'determination.citation.url': mapDetermination((d) => ({
      ...d,
      citation: { ...d.citation, url: null },
    })),
    'determination.answers.key': mapAnswer('key', 'inside_buffer'),
    'determination.answers.label': mapAnswer('label', 'Inside the setback'),
    'determination.answers.recordedText': mapAnswer('recordedText', 'The parcel is inside.'),
    'determination.answers.satisfies': mapAnswers((answers) =>
      answers.map((a) => ({ ...a, satisfies: !a.satisfies })),
    ),
    'determination.answers.requires': mapAnswers((answers) =>
      answers.map((a, i) => (i === 0 ? { ...a, requires: 'reason' } : a)),
    ),
    'agency_recipient.key': mapAgency((a) => ({ ...a, key: 'applicant' })),
    'agency_recipient.label': mapAgency((a) => ({ ...a, label: 'Vellmora Rivers Office' })),
    'agency_recipient.shortLabel': mapAgency((a) => ({ ...a, shortLabel: 'Rivers Office' })),
    'agency_recipient.scope': mapAgency((a) => ({ ...a, scope: 'local' })),
    'board_type.key': mapBoardType((b) => ({ ...b, key: 'land_board' })),
    'board_type.function': mapBoardType((b) => ({ ...b, function: 'planning' })),
    'board_type.article': mapBoardType((b) => ({ ...b, article: 'an' })),
    'board_type.label': mapBoardType((b) => ({ ...b, label: 'Vellmora Orchard Council' })),
    'board_type.defaultShortName': mapBoardType((b) => ({ ...b, defaultShortName: 'Orchard' })),
    'board_type.shortLabel': mapBoardType((b) => ({ ...b, shortLabel: 'Orchard Council' })),
    'board_type.abbreviation': mapBoardType((b) => ({ ...b, abbreviation: 'OC' })),
    'board_type.description': mapBoardType((b) => ({ ...b, description: 'Fictional orchards.' })),
  }
}
