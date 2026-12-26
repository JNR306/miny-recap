// Public import facade. Keep application imports stable while the actual
// implementation lives in focused database, import, and query modules.
export type {
  AdvancementCriterionRecord,
  AdvancementRecord,
  ImportProgress,
  ImportSelection,
  ImportedFolderType,
  LocalImportSummary,
  LogEntryRecord,
  LogEventRecord,
  PlayerNameAssignments,
  PlayerRecord,
  PreparedImportResult,
  SourceFileRecord,
  StatisticRecord,
  StoredImportSummary,
  UnmatchedPlayerIdentity,
} from './database-types'

export type { PlayerSessionRecord } from './session-reconstruction'

export {
  clearLocalImportDatabase,
  deleteLocalImportData,
} from './indexed-db'

export {
  completePlayerMatching,
  importMinecraftData,
} from './minecraft-import'

export {
  getImportLogEvents,
  getImportPageData,
  getImportPageDataByType,
  getLatestLocalImport,
  getPlayerAdvancements,
  getPlayerLogEvents,
  getPlayerPageData,
  getPlayerSessions,
  getPlayerStatistics,
  searchLogEntries,
} from './minecraft-queries'
