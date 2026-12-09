import { describe, expect, it } from 'vitest'
import { emitYaml } from './emitYaml'
import { readYamlText } from './readYaml'

const TRICKY = {
  paragraph: '1',
  version: '0.15.0',
  flag: 'yes',
  date: '2027-05-12',
  nil: 'null',
  tilde: '~',
  hex: '0x1F',
  exp: '1e3',
  lead: ' padded',
  colon: 'a: b',
  hash: 'a # b',
  multi: 'line one\nline two\n',
  noTrail: 'a\nb',
  curly: 'owner’s',
  empty: '',
  list: ['a', 'b'],
  nested: [{ k: 1 }],
  emptyList: [],
  emptyObj: {},
  n: 0,
  neg: -2.5,
  t: true,
  f: false,
  z: null,
}
const x = (n: number) => 'x'.repeat(n)
const readBack = (value: unknown) => readYamlText('f.yaml', emitYaml(value))

describe('emitYaml', () => {
  it('reads back every value it writes', () =>
    expect(readYamlText('f.yaml', emitYaml(TRICKY))).toMatchObject({ ok: true, value: TRICKY }))
  it('writes the same text twice', () => expect(emitYaml(TRICKY)).toBe(emitYaml(TRICKY)))
  it('keeps key order', () => expect(emitYaml({ b: 1, a: 2 })).toBe('b: 1\na: 2\n'))
  it('writes a short list of scalars on one line', () =>
    expect(emitYaml({ actors: ['official', 'applicant'] })).toBe('actors: [official, applicant]\n'))
  it('drops undefined keys', () => expect(emitYaml({ a: 1, b: undefined })).toBe('a: 1\n'))
  it('refuses what YAML cannot hold, naming the path', () => {
    expect(() => emitYaml({ a: [{ f: () => null }] })).toThrow('emit: a.0.f holds a function')
    expect(() => emitYaml({ m: new Map() })).toThrow('emit: m holds a Map')
    expect(() => emitYaml({ d: new Date(0) })).toThrow('emit: d holds a Date')
    expect(() => emitYaml({ x: Number.NaN })).toThrow('emit: x holds NaN')
    expect(() => emitYaml({ x: [undefined] })).toThrow('emit: x.0 holds undefined')
  })
  it('refuses the other values YAML cannot hold', () => {
    expect(() => emitYaml({ s: new Set() })).toThrow('emit: s holds a Set')
    expect(() => emitYaml({ b: 1n })).toThrow('emit: b holds a bigint')
    expect(() => emitYaml({ i: Number.POSITIVE_INFINITY })).toThrow('emit: i holds an infinity')
    expect(() => emitYaml({ z: -0 })).toThrow('emit: z holds -0')
  })
  it('writes an object used twice in full, with no anchor', () => {
    const citation = { label: 'Act 5', url: 'https://laws.example/5' }
    expect(emitYaml({ a: citation, b: citation })).toBe(
      'a:\n  label: Act 5\n  url: https://laws.example/5\nb:\n  label: Act 5\n  url: https://laws.example/5\n',
    )
  })
  it('keeps keys that look like other types as strings', () =>
    expect(readBack({ '1': 'a', true: 'b', null: 'c', n: 'd', yes: 'e' })).toMatchObject({
      ok: true,
      value: { '1': 'a', true: 'b', null: 'c', n: 'd', yes: 'e' },
    }))
  it('never folds a long string', () => {
    const long = `${x(150)} ${x(150)}`
    expect(emitYaml({ long })).toBe(`long: ${long}\n`)
  })
  it('keeps a multi-line string with a long line as a block literal', () => {
    const text = `short\n${'word '.repeat(40).trimEnd()}\n`
    expect(emitYaml({ text })).toBe(`text: |\n  short\n  ${'word '.repeat(40).trimEnd()}\n`)
    expect(readBack({ text })).toMatchObject({ ok: true, value: { text } })
  })
  it('reads back block literals with leading spaces and extra trailing lines', () => {
    const value = { lead: '  two\nlines\n', trail: 'a\n\n', after: 1 }
    expect(readBack(value)).toMatchObject({ ok: true, value })
  })
  it('reads back scalars that would break a flow list', () => {
    const value = { list: ['a,b', 'c]', '{d', '- e', 'f: g', '', 'h # i'] }
    expect(readBack(value)).toMatchObject({ ok: true, value })
  })
  it('writes a list of scalars on one line up to 100 columns under a key', () => {
    expect(emitYaml({ k: [x(95)] })).toBe(`k: [${x(95)}]\n`)
    expect(emitYaml({ k: [x(96)] })).toBe(`k:\n  - ${x(96)}\n`)
  })
  it('counts the indentation of a key inside a list item', () => {
    expect(emitYaml({ a: [{ k: [x(91)] }] })).toBe(`a:\n  - k: [${x(91)}]\n`)
    expect(emitYaml({ a: [{ k: [x(92)] }] })).toBe(`a:\n  - k:\n      - ${x(92)}\n`)
  })
  it('counts the indentation of a list inside a list', () => {
    expect(emitYaml({ a: [[x(94)]] })).toBe(`a:\n  - [${x(94)}]\n`)
    expect(emitYaml({ a: [[x(95)]] })).toBe(`a:\n  - - ${x(95)}\n`)
  })
  it('writes a multi-line string in a list as a block literal', () =>
    expect(emitYaml({ list: ['a\nb\n'] })).toBe('list:\n  - |\n    a\n    b\n'))
  it('writes a list at the root', () => {
    expect(emitYaml([{ key: 'xx.a' }, { key: 'xx.b' }])).toBe('- key: xx.a\n- key: xx.b\n')
    expect(emitYaml([])).toBe('[]\n')
  })
})
