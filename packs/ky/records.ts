import type { ResidencyRule } from '@/features/packs/schema'

export const KY_RESIDENCY: ResidencyRule = {
  citation: 'KRS 61.872(2)(a)',
  categories: [
    {
      key: 'individual',
      label: 'An individual residing in Kentucky',
      citation: 'KRS 61.870(10)(a)',
      inStatement: true,
    },
    {
      key: 'domestic_business',
      label: 'A domestic business entity with a location in Kentucky',
      citation: 'KRS 61.870(10)(b)',
      inStatement: true,
    },
    {
      key: 'foreign_business',
      label: 'A foreign business entity registered with the Secretary of State',
      citation: 'KRS 61.870(10)(c)',
      inStatement: true,
    },
    {
      key: 'employed_in_state',
      label: 'An individual employed and working at a location in Kentucky',
      citation: 'KRS 61.870(10)(d)',
      inStatement: true,
    },
    {
      key: 'property_owner',
      label: 'An individual or business entity that owns real property in Kentucky',
      citation: 'KRS 61.870(10)(e)',
      inStatement: true,
    },
    {
      key: 'authorized_agent',
      label: 'Authorized to act on behalf of a person or entity above',
      citation: 'KRS 61.870(10)(f)',
      inStatement: true,
    },
    {
      key: 'news_gathering',
      label: 'A news-gathering organization',
      citation: 'KRS 61.870(10)(g)',
      inStatement: false,
    },
  ],
}

export const KY_DELAY_INSPECTION = { citation: 'KRS 61.872(5)' }
