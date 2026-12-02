import { NOT_APPLICABLE, perPack } from '@/test/packSuite/perPack'

const MUBC = 'me.code.mubc'
const MUBEC = 'me.code.mubec'
const STATE_CODE = 'state_code'

export interface ProgramFixture {
  readonly permitsEnabled: boolean
  readonly codeChoice: string | null
  readonly residents: number | null
}

export interface LocalOptionCase {
  readonly label: string
  readonly filedUnder: ProgramFixture
  readonly changedTo: ProgramFixture
}

export interface SettingsAttempt {
  readonly label: string
  readonly program: ProgramFixture
}

export interface LocalOptionsPlan {
  readonly cases: readonly LocalOptionCase[]
  readonly settingsAttempts: readonly SettingsAttempt[]
  readonly settingsShown: readonly ProgramFixture[]
}

export const LOCAL_OPTIONS = perPack<LocalOptionsPlan>('LOCAL_OPTIONS', [
  [
    'me',
    {
      cases: [
        {
          label: 'permits switched off after filing',
          filedUnder: { permitsEnabled: true, codeChoice: MUBC, residents: 3000 },
          changedTo: { permitsEnabled: false, codeChoice: MUBC, residents: 3000 },
        },
        {
          label: 'town adopts a code after filing',
          filedUnder: { permitsEnabled: true, codeChoice: null, residents: 3000 },
          changedTo: { permitsEnabled: true, codeChoice: MUBEC, residents: 3000 },
        },
        {
          label: 'town drops its code after filing',
          filedUnder: { permitsEnabled: true, codeChoice: MUBEC, residents: 3000 },
          changedTo: { permitsEnabled: true, codeChoice: null, residents: 3000 },
        },
      ],
      settingsAttempts: [
        {
          label: 'no code at 4000 residents',
          program: { permitsEnabled: true, codeChoice: null, residents: 4000 },
        },
        {
          label: 'building code at 4001 residents',
          program: { permitsEnabled: true, codeChoice: MUBC, residents: 4001 },
        },
        {
          label: 'building and energy code at 4001 residents',
          program: { permitsEnabled: true, codeChoice: MUBEC, residents: 4001 },
        },
        {
          label: 'a code the state does not offer',
          program: { permitsEnabled: true, codeChoice: STATE_CODE, residents: 1200 },
        },
      ],
      settingsShown: [
        { permitsEnabled: true, codeChoice: null, residents: null },
        { permitsEnabled: false, codeChoice: MUBC, residents: 4001 },
      ],
    },
  ],
  [
    'nh',
    {
      cases: [],
      settingsAttempts: [
        {
          label: 'the state code',
          program: { permitsEnabled: true, codeChoice: STATE_CODE, residents: null },
        },
        {
          label: 'no code',
          program: { permitsEnabled: true, codeChoice: null, residents: null },
        },
        {
          label: 'a code the state does not offer',
          program: { permitsEnabled: true, codeChoice: MUBC, residents: null },
        },
      ],
      settingsShown: [
        { permitsEnabled: true, codeChoice: STATE_CODE, residents: null },
        { permitsEnabled: false, codeChoice: null, residents: null },
      ],
    },
  ],
  ['xx', NOT_APPLICABLE],
  ['ky', NOT_APPLICABLE],
])
