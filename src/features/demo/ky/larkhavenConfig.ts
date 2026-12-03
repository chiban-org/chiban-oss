import type { Db } from '@/db/client'
import type { Actor } from '@/features/auth/actor'
import { createBoard, renameBoard } from '@/features/boards/boardAdmin'
import { boardSettingsDefault } from '@/features/boards/boardSettingsSchema'
import { activeBoards } from '@/features/boards/townBoards'
import { addFineEntry } from '@/features/citations/fineSchedule'
import { adoptStarter } from '@/features/config/adoptStarter'
import type { ConfigKind } from '@/features/config/kindNames'
import { publishNewVersion } from '@/features/config/publish'
import { LARKHAVEN } from '@/features/demo/ky/larkhavenTown'
import { must } from '@/features/demo/seedPermitSupport'
import { activePack } from '@/features/packs/registry'
import { setResidencyStatementRequired } from '@/features/rtk/residencySetting'
import type { TownProfileBody } from '@/features/town/profileSchema'
import type { CivilDate } from '@/types/civilDate'

const CITY_HALL_BOARD = 'Larkhaven City Hall bulletin board'
const CITY_HALL_MAIL = '210 Main Street, Larkhaven, KY 40000'

export const LARKHAVEN_BOARD_NAMES = {
  planning_commission: { name: 'Larkhaven Planning Commission', shortName: 'Planning Commission' },
  board_of_adjustment: {
    name: 'Larkhaven Board of Adjustment',
    shortName: 'Board of Adjustment',
  },
  legislative_body: { name: 'Larkhaven City Council', shortName: 'City Council' },
  code_enforcement_board: {
    name: 'Larkhaven Code Enforcement Board',
    shortName: 'Code Enforcement Board',
  },
} as const

export const LARKHAVEN_FINE = {
  offerKey: 'ordinance',
  ordinanceSection: 'Larkhaven Code of Ordinances 92.04, tall grass and weeds',
  label: 'Tall grass and weeds',
  fine: { kind: 'two_fines', uncontestedFineCents: 5000, contestedMaxCents: 25000 },
  civilOffenseConfirmed: true,
} as const

export const LARKHAVEN_CONTACTS = {
  key: 'default',
  commission: null,
  agencies: {
    administrative_official: {
      name: 'Administrative official',
      mailingAddress: CITY_HALL_MAIL,
    },
  },
  municipalities: [
    {
      key: 'brindle_fork',
      name: 'City of Brindle Fork',
      mailingAddress: '3 Market Street, Brindle Fork, KY 40000',
      reviewingAuthority: {
        name: 'Tessaly County Planning Commission',
        mailingAddress: '8 Courthouse Square, Tessaly County, KY 40000',
      },
    },
  ],
  waterSuppliers: [],
}

function townProfile(): TownProfileBody {
  return {
    key: 'default',
    officeName: 'Planning and Zoning Office',
    addressLines: [...LARKHAVEN.addressLines],
    phone: '859-555-0140',
    email: 'planning@larkhaven.example',
    website: 'https://larkhaven.example',
    officeHours: 'Monday to Friday, 8 to 4:30',
    logo: null,
    letterhead: {
      logoPosition: 'left',
      contactLines: { address: true, phone: true, email: true, website: true, officeHours: false },
      footerText: 'City of Larkhaven Planning and Zoning Office.',
      pageNumbers: true,
    },
    boardOverrides: {},
    signers: [
      {
        role: 'building_official',
        name: 'Dana Booth',
        title: 'Building Inspector',
        signature: null,
      },
      {
        role: 'land_use_administrator',
        name: 'Avery Admin',
        title: 'Administrative Official',
        signature: null,
      },
      {
        role: 'planning_board_chair',
        name: 'Robin Vale',
        title: 'Chair, Planning Commission',
        signature: null,
      },
      {
        role: 'zba_chair',
        name: 'Drew Hale',
        title: 'Chair, Board of Adjustment',
        signature: null,
      },
      {
        role: 'code_enforcement_officer',
        name: 'Dana Booth',
        title: 'Code Enforcement Officer',
        signature: null,
      },
      { role: 'town_clerk', name: 'Rae Records', title: 'City Clerk', signature: null },
    ],
  }
}

function publisher(db: Db, admin: Actor, signal: AbortSignal) {
  return async (kind: ConfigKind, body: object) => {
    const published = await db.transaction((tx) =>
      publishNewVersion(tx, admin, { kind, key: 'default', body }, 'config.publish', signal),
    )
    must(published, `publish ${kind}`)
  }
}

async function nameBoards(db: Db, admin: Actor, signal: AbortSignal): Promise<void> {
  for (const board of await activeBoards(db)) {
    const wanted = (LARKHAVEN_BOARD_NAMES as Record<string, { name: string; shortName: string }>)[
      board.kind
    ]
    if (wanted === undefined) continue
    must(await renameBoard(db, admin, { boardId: board.id, ...wanted }, signal), 'rename board')
  }
  for (const kind of ['legislative_body', 'code_enforcement_board'] as const) {
    must(
      await createBoard(db, admin, { kind, ...LARKHAVEN_BOARD_NAMES[kind] }, signal),
      `create ${kind}`,
    )
  }
}

async function boardSettings(db: Db, layersConfirmedOn: CivilDate) {
  const active = await activeBoards(db)
  const body = boardSettingsDefault(active)
  const kindOf = new Map(active.map((b) => [b.id, b.kind]))
  return {
    ...body,
    boards: body.boards.map((entry) => ({
      ...entry,
      publicNotice: {
        ...entry.publicNotice,
        newspaper:
          kindOf.get(entry.boardId) === 'board_of_adjustment' ? 'Larkhaven Weekly Courier' : null,
        bulletinBoards: [CITY_HALL_BOARD],
      },
    })),
    abutters: {
      ...body.abutters,
      projectionEnabled: false,
      layersConfirmedBy: 'Administrative Official',
      layersConfirmedOn,
    },
  }
}

export async function seedLarkhavenConfig(
  db: Db,
  admin: Actor,
  input: { layersConfirmedOn: CivilDate; fineEffectiveFrom: CivilDate },
  signal: AbortSignal,
): Promise<void> {
  await nameBoards(db, admin, signal)
  const publish = publisher(db, admin, signal)
  await publish('town_profile', townProfile())
  await publish('local_options', {
    key: 'default',
    values: {
      commission_recommendation_days: '60',
      map_amendment_regime: 'krs_100_211',
      single_family_permits: true,
      code_enforcement_board: true,
      ceb_hears_zoning: false,
      expanded_plan_review: false,
    },
    facts: {},
  })
  await publish('regional_contacts', LARKHAVEN_CONTACTS)
  await publish('board_settings', await boardSettings(db, input.layersConfirmedOn))
  await publish('inspection_settings', activePack().inspectionSettingsDefault)
  for (const starter of activePack().starters) {
    const adopted = await adoptStarter(db, admin, starter.id, signal)
    if (!adopted.ok && adopted.error !== 'already_adopted') must(adopted, `adopt ${starter.id}`)
  }
  must(await setResidencyStatementRequired(db, admin, true, signal), 'residency statement')
  must(
    await addFineEntry(
      db,
      admin,
      { ...LARKHAVEN_FINE, effectiveFrom: input.fineEffectiveFrom },
      signal,
    ),
    'fine schedule entry',
  )
}
