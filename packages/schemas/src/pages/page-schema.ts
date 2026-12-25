
export type PageFieldType =
  | 'text'
  | 'number'
  | 'boolean'
  | 'timestamp'
  | 'duration'
  | 'object'
  | 'text-list'
  | 'statistic-list'
  | 'advancement-list'
  | 'session-list'
  | 'event-list'

export interface PageFieldSchema<TValue = unknown> {
  label: string
  type: PageFieldType
  description?: string
  nullable?: boolean
}

export interface PageDataSchema<TData extends object = Record<string, unknown>> {
  type: string
  version: number
  title: string
  description: string
  fields: {
    [K in keyof TData]: PageFieldSchema<TData[K]>
  }
}
