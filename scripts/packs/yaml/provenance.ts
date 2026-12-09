import { type NodePositions, pathId, type TreePath } from './positions'

export type Located = { file: string; line: number; col: number }

export interface Provenance {
  locate(path: TreePath, as: 'key' | 'value'): Located | null
}

export type Mount = {
  at: TreePath
  file: string
  nodes: NodePositions
  from: TreePath
  rootKey: Located | null
}

function isPrefix(prefix: TreePath, path: TreePath): boolean {
  return pathId(path.slice(0, prefix.length)) === pathId(prefix)
}

function searchMount(mount: Mount, rest: TreePath, as: 'key' | 'value'): Located | null {
  if (as === 'key' && rest.length === 0 && mount.rootKey !== null) return mount.rootKey
  for (let n = rest.length; n >= 0; n -= 1) {
    const inFile = [...mount.from, ...rest.slice(0, n)]
    const exact = n === rest.length && as === 'key' ? mount.nodes.key(inFile) : null
    const position = exact ?? mount.nodes.value(inFile)
    if (position !== null) return { file: mount.file, ...position }
  }
  return null
}

export function provenanceOf(mounts: readonly Mount[]): Provenance {
  const deepestFirst = [...mounts].sort((a, b) => b.at.length - a.at.length)
  return {
    locate(path, as) {
      for (const mount of deepestFirst) {
        if (!isPrefix(mount.at, path)) continue
        const found = searchMount(mount, path.slice(mount.at.length), as)
        if (found !== null) return found
      }
      return null
    },
  }
}
