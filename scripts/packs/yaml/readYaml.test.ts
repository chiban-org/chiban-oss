import { describe, expect, it } from 'vitest'
import { readYamlText } from './readYaml'

const read = (text: string) => readYamlText('f.yaml', text)

describe('readYamlText', () => {
  it('keeps dates, versions and yes as strings', () =>
    expect(read('date: 2027-05-12\nversion: 0.15.0\nanswer: yes\n')).toMatchObject({
      ok: true,
      value: { date: '2027-05-12', version: '0.15.0', answer: 'yes' },
    }))
  it('reads numbers, null and tilde', () =>
    expect(read('n: 7\nempty: null\ntilde: ~\n')).toMatchObject({
      ok: true,
      value: { n: 7, empty: null, tilde: null },
    }))
  it('reads the core schema numbers and the key n as a string', () =>
    expect(read('hex: 0x1F\nexp: 1e3\nn: no\n')).toEqual(
      expect.objectContaining({ ok: true, value: { hex: 31, exp: 1000, n: 'no' } }),
    ))
  it('keeps a block scalar exactly', () =>
    expect(read('text: |\n  two\n  lines\n')).toMatchObject({
      ok: true,
      value: { text: 'two\nlines\n' },
    }))
  it('gives the line and column of a value and of its key', () => {
    const result = read('a:\n  b:\n    - x\n    - y: 1\n')
    if (!result.ok) throw new Error('expected ok')
    expect([result.nodes.value(['a', 'b', 1, 'y']), result.nodes.key(['a', 'b', 1, 'y'])]).toEqual([
      { line: 4, col: 10 },
      { line: 4, col: 7 },
    ])
  })
  it('gives the position of the root value', () => {
    const result = read('\na: 1\n')
    if (!result.ok) throw new Error('expected ok')
    expect([result.nodes.value([]), result.nodes.key([])]).toEqual([{ line: 2, col: 1 }, null])
  })
  it('reads an empty file as null', () => expect(read('')).toMatchObject({ ok: true, value: null }))
  it('refuses a duplicate key at the second key', () =>
    expect(read('a: 1\na: 2\n')).toEqual({
      ok: false,
      issues: ['f.yaml:2:1 YAML: duplicate key a'],
    }))
  it('refuses a comment', () =>
    expect(read('a: 1 # why\n')).toEqual({
      ok: false,
      issues: ['f.yaml:1:6 YAML: comments are not allowed; put the reason in a label or citation'],
    }))
  it('refuses a comment on a line of its own and inside a list', () =>
    expect(read('# head\na:\n  - 1\n  # inside\n  - 2\n')).toEqual({
      ok: false,
      issues: [
        'f.yaml:1:1 YAML: comments are not allowed; put the reason in a label or citation',
        'f.yaml:4:3 YAML: comments are not allowed; put the reason in a label or citation',
      ],
    }))
  it('reads a hash inside quotes as text', () =>
    expect(read("a: 'x # y'\n")).toMatchObject({ ok: true, value: { a: 'x # y' } }))
  it('refuses anchors and aliases', () =>
    expect(read('a: &x 1\nb: *x\n')).toEqual({
      ok: false,
      issues: [
        expect.stringMatching(/^f\.yaml:1:\d+ YAML: anchors and aliases are not allowed$/),
        expect.stringMatching(/^f\.yaml:2:\d+ YAML: anchors and aliases are not allowed$/),
      ],
    }))
  it('refuses a merge key', () =>
    expect(read('<<: {a: 1}\n')).toEqual({
      ok: false,
      issues: ['f.yaml:1:1 YAML: merge keys are not allowed'],
    }))
  it('refuses a tag', () =>
    expect(read('a: !!str 1\n')).toEqual({
      ok: false,
      issues: ['f.yaml:1:4 YAML: tags are not allowed'],
    }))
  it('refuses a second document', () =>
    expect(read('a: 1\n---\nb: 2\n')).toEqual({
      ok: false,
      issues: ['f.yaml:2:1 YAML: a file holds one document'],
    }))
  it('refuses a key that is not a string', () =>
    expect(read('1: a\n')).toEqual({
      ok: false,
      issues: ['f.yaml:1:1 YAML: key 1 is not a string; quote it'],
    }))
  it('reports a syntax error with its position', () =>
    expect(read('a: [1, 2\n')).toEqual({
      ok: false,
      issues: [expect.stringMatching(/^f\.yaml:\d+:\d+ YAML: /)],
    }))
  it('gives an empty file a root position', () => {
    const result = read('')
    if (!result.ok) throw new Error('expected ok')
    expect(result.nodes.value([])).toEqual({ line: 1, col: 1 })
  })
  it.each([
    ['-0', 'f.yaml:1:4 YAML: -0 cannot be kept in the artifact; write 0'],
    ['.inf', 'f.yaml:1:4 YAML: .inf cannot be kept in the artifact; write a finite number'],
    ['-.inf', 'f.yaml:1:4 YAML: -.inf cannot be kept in the artifact; write a finite number'],
    ['.nan', 'f.yaml:1:4 YAML: .nan cannot be kept in the artifact; write a finite number'],
  ])('refuses the number %s, which JSON cannot hold', (text, issue) =>
    expect(read(`n: ${text}\n`)).toEqual({ ok: false, issues: [issue] }))
  it('refuses a YAML version directive other than 1.2', () =>
    expect(read('%YAML 2.0\n---\na: 1\n')).toEqual({
      ok: false,
      issues: ['f.yaml:1:7 YAML: Unsupported YAML version 2.0'],
    }))
})
