import { type BoardType, boardKindNamesOf } from '@/features/packs/schema'

function named(
  key: string,
  fn: BoardType['function'],
  label: string,
  description: string,
): BoardType {
  return {
    key,
    function: fn,
    article: 'a',
    label,
    defaultShortName: label,
    shortLabel: label,
    abbreviation: label,
    description,
  }
}

export const ME_BOARD_TYPES: BoardType[] = [
  named('planning_board', 'planning', 'Planning Board', 'Reviews subdivisions and site plans.'),
  {
    key: 'zba',
    function: 'appeals',
    article: 'a',
    label: 'Board of Appeals',
    defaultShortName: 'Board of Appeals',
    shortLabel: 'Board of Appeals',
    abbreviation: 'BOA',
    description: 'Hears variances and appeals of administrative decisions.',
  },
  named(
    'historic_district_commission',
    'advisory',
    'Historic Preservation Commission',
    'Reviews changes to historic buildings and districts.',
  ),
  named(
    'building_code_board_of_appeals',
    'advisory',
    'Building Code Appeals Board',
    'Hears appeals of building code decisions where the town has set one up.',
  ),
  named(
    'conservation_commission',
    'advisory',
    'Conservation Commission',
    'Advises on wetlands, open space and conservation land.',
  ),
  named(
    'heritage_commission',
    'advisory',
    'Heritage Commission',
    'Advises on historic buildings, landmarks and town heritage.',
  ),
  named(
    'agricultural_commission',
    'advisory',
    'Agricultural Commission',
    'Advises on farmland and agricultural use.',
  ),
  named(
    'housing_commission',
    'advisory',
    'Housing Commission',
    'Advises on housing needs and affordable housing.',
  ),
  {
    key: 'other',
    function: 'advisory',
    article: 'a',
    label: 'Other board or committee',
    defaultShortName: 'Board',
    shortLabel: 'Board',
    abbreviation: 'Board',
    description: 'Any other town body that meets and keeps minutes.',
  },
]

export const ME_BOARD_KINDS = boardKindNamesOf(ME_BOARD_TYPES)
