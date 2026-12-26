import type { PlayerSessionRecord } from './session-reconstruction'

export type ImportedFolderType = 'statistics' | 'advancements' | 'logs'

export interface ImportSelection {
  statistics: File[]
  advancements: File[]
  logs: File[]
}

export interface ImportProgress {
  message: string
  processedRecords: number
  totalFiles: number
  completedFiles: number
}

export interface LocalImportSummary {
  importId: string
  playerCount: number
  pagePlayerCount: number
  generatedPageCount: number
  statisticsEntries: number
  advancementEntries: number
  advancementCriteria: number
  logEntries: number
  logEventCount: number
  sessionCount: number
  matchedSessions: number
  openSessions: number
  unmatchedJoins: number
  unmatchedLeaves: number
  invalidDurationSessions: number
  sourceFiles: number
}

export interface PlayerRecord {
  id: string
  importId: string
  uuid: string
  playerName: string | null
  statisticsFiles: number
  advancementFiles: number
}

export interface StatisticRecord {
  id: string
  importId: string
  uuid: string
  category: string
  statistic: string
  value: number
}

export interface AdvancementRecord {
  id: string
  importId: string
  uuid: string
  advancement: string
  kind: 'advancement' | 'recipe'
  completed: boolean
  criteria: Record<string, unknown>
}

export interface AdvancementCriterionRecord {
  id: string
  importId: string
  uuid: string
  advancement: string
  criterion: string
  value: unknown
}

export interface LogEventRecord {
  id: string
  importId: string
  sourceFile: string
  lineNumber: number
  player: string
  playerKey: string
  eventType: 'join' | 'leave'
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  timestampEstimated: boolean
  level: string | null
}

export interface StoredImportSummary extends LocalImportSummary {
  createdAt: number
  completedAt: number | null
  status: 'importing' | 'matching' | 'complete'
}

export interface UnmatchedPlayerIdentity {
  uuid: string
  suggestedNames: string[]
}

export interface PreparedImportResult {
  summary: LocalImportSummary
  unmatchedPlayers: UnmatchedPlayerIdentity[]
  availablePlayerNames: string[]
}

export type PlayerNameAssignments = Record<string, string>

export interface SourceFileRecord {
  id: string
  importId: string
  type: ImportedFolderType
  name: string
  path: string
  size: number
  lastModified: number
  compressed: boolean
  blob: Blob
}

export interface ParsedLogLine {
  message: string
  date: string | null
  time: string | null
  timestamp: number | null
  timestampEstimated: boolean
  level: string | null
  player: string | null
  eventType: 'join' | 'leave' | null
  timestampPresent: boolean
}

export interface LogEntryRecord extends ParsedLogLine {
  id: string
  importId: string
  sourceFile: string
  lineNumber: number
}

export type { PlayerSessionRecord }
