export type Position = { line: number; col: number }
export type TreePath = readonly (string | number)[]

export interface NodePositions {
  value(path: TreePath): Position | null
  key(path: TreePath): Position | null
}

export interface PositionTable {
  readonly nodes: NodePositions
  record(path: TreePath, as: 'key' | 'value', position: Position): void
}

export function pathId(path: TreePath): string {
  return JSON.stringify(path)
}

export function positionTable(): PositionTable {
  const values = new Map<string, Position>()
  const keys = new Map<string, Position>()
  return {
    nodes: {
      value: (path) => values.get(pathId(path)) ?? null,
      key: (path) => keys.get(pathId(path)) ?? null,
    },
    record(path, as, position) {
      ;(as === 'key' ? keys : values).set(pathId(path), position)
    },
  }
}
