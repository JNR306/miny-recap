export type FolderType = 'statistics' | 'logs' | 'advancements'
export type ProgressOutcome = 'matching' | 'results' | 'error'

export interface RecapLink {
  playerKey: string
  name: string
  uuid: string
  url: string
  payloadSizeBytes: number
}

export const emptyFolderRecord = <T>(value: T): Record<FolderType, T> => ({
  statistics: value,
  logs: value,
  advancements: value,
})
