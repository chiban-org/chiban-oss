export interface TransitionKeyRef {
  key: string
  site: string
}

export type AnyOf<T extends readonly unknown[]> = T[number]

export type AllOf<T extends readonly unknown[]> = T extends readonly [infer Head, ...infer Rest]
  ? Head & AllOf<Rest>
  : unknown
