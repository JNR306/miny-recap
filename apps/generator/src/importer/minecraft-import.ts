import {
  getMinecraftPlayerUuid,
  inspectAdvancementDocument,
  inspectStatisticsDocument,
  parseMinecraftJsonObject,
} from './minecraft-data-files'
import {
  compareLogFiles,
  getLogFilePath,
  getLogUuidNamePair,
  isSupportedLogArchive,
  normalizePlayerName,
  processMinecraftLogFile,
} from './minecraft-log-parser'
import {
  BATCH_SIZE,
  createId,
  openDatabase,
  removeImportData,
  writeBatch,
  writeBatches,
} from './indexed-db'
import {
  reconstructPlayerSessions,
  type SessionEventInput,
} from './session-reconstruction'
import type {
  AdvancementCriterionRecord,
  AdvancementRecord,
  ImportProgress,
  ImportSelection,
  LocalImportSummary,
  LogEventRecord,
  PlayerRecord,
  PreparedImportResult,
  SourceFileRecord,
  StatisticRecord,
  StoredImportSummary,
  UnmatchedPlayerIdentity,
} from './database-types'

type ImportManifest = StoredImportSummary

type ProgressReporter = (message: string) => void

interface PlayerIdentityObservations {
  namesByUuid: Map<string, Map<string, string>>
  uuidsByName: Map<string, Set<string>>
  displayNames: Map<string, string>
}

function emptySummary(importId: string): LocalImportSummary {
  return {
    importId,
    playerCount: 0,
    pagePlayerCount: 0,
    generatedPageCount: 0,
    statisticsEntries: 0,
    advancementEntries: 0,
    advancementCriteria: 0,
    logEntries: 0,
    logEventCount: 0,
    sessionCount: 0,
    matchedSessions: 0,
    openSessions: 0,
    unmatchedJoins: 0,
    unmatchedLeaves: 0,
    invalidDurationSessions: 0,
    sourceFiles: 0,
  }
}

function playerUuid(file: File): string {
  const uuid = getMinecraftPlayerUuid(file.name)
  if (!uuid) throw new Error(`Could not determine a valid player UUID from ${file.name}.`)
  return uuid
}

function getPlayer(players: Map<string, PlayerRecord>, importId: string, uuid: string): PlayerRecord {
  let player = players.get(uuid)
  if (!player) {
    player = {
      id: createId(importId, uuid),
      importId,
      uuid,
      playerName: null,
      statisticsFiles: 0,
      advancementFiles: 0,
    }
    players.set(uuid, player)
  }
  return player
}

async function saveSourceFile(
  database: IDBDatabase,
  importId: string,
  type: SourceFileRecord['type'],
  file: File,
): Promise<void> {
  const path = getLogFilePath(file)
  await writeBatch(database, 'sourceFiles', [{
    id: createId(importId, type, path),
    importId,
    type,
    name: file.name,
    path,
    size: file.size,
    lastModified: file.lastModified,
    compressed: type === 'logs' && file.name.endsWith('.log.gz'),
    blob: file.slice(0, file.size, file.type),
  } satisfies SourceFileRecord])
}

function observeName(observations: PlayerIdentityObservations, uuid: string, name: string): void {
  const normalized = normalizePlayerName(name)
  if (!normalized) return

  const names = observations.namesByUuid.get(uuid) ?? new Map<string, string>()
  names.set(normalized, name.trim())
  observations.namesByUuid.set(uuid, names)

  const uuids = observations.uuidsByName.get(normalized) ?? new Set<string>()
  uuids.add(uuid)
  observations.uuidsByName.set(normalized, uuids)
}

function matchObservedPlayerNames(
  players: PlayerRecord[],
  observations: PlayerIdentityObservations,
): void {
  for (const player of players) {
    const names = observations.namesByUuid.get(player.uuid)
    if (names?.size !== 1) continue

    const firstEntry = names.entries().next().value
    if (!firstEntry) continue

    const [normalizedName, displayName] = firstEntry
    const observedUuids = observations.uuidsByName.get(normalizedName)

    if (observedUuids?.size === 1 && observedUuids.has(player.uuid)) {
      player.playerName = displayName
    }
  }
}

function availableNames(
  players: PlayerRecord[],
  observations: PlayerIdentityObservations,
): string[] {
  const assigned = new Set(
    players.filter((player) => player.playerName).map((player) => normalizePlayerName(player.playerName!)),
  )
  return [...observations.displayNames]
    .filter(([key]) => !assigned.has(key))
    .map(([, name]) => name)
    .sort((a, b) => a.localeCompare(b))
}

async function importStatistics(
  database: IDBDatabase,
  importId: string,
  files: File[],
  players: Map<string, PlayerRecord>,
  summary: LocalImportSummary,
  report: ProgressReporter,
  fileCompleted: () => void,
): Promise<void> {
  for (const file of files) {
    report(`Importing statistics: ${file.name}`)
    const uuid = playerUuid(file)
    const document = parseMinecraftJsonObject(await file.text(), file.name)
    const inspection = inspectStatisticsDocument(document)
    if (inspection.error) throw new Error(`${file.name}: ${inspection.error}`)

    await saveSourceFile(database, importId, 'statistics', file)
    getPlayer(players, importId, uuid).statisticsFiles += 1
    const records: StatisticRecord[] = inspection.entries.map((entry) => ({
      id: createId(importId, uuid, entry.category, entry.statistic),
      importId,
      uuid,
      category: entry.category,
      statistic: entry.statistic,
      value: entry.value,
    }))
    await writeBatches(database, 'statistics', records)
    summary.statisticsEntries += records.length
    summary.sourceFiles += 1
    fileCompleted()
  }
}

async function importAdvancements(
  database: IDBDatabase,
  importId: string,
  files: File[],
  players: Map<string, PlayerRecord>,
  summary: LocalImportSummary,
  report: ProgressReporter,
  fileCompleted: () => void,
): Promise<void> {
  for (const file of files) {
    report(`Importing advancements: ${file.name}`)
    const uuid = playerUuid(file)
    const document = parseMinecraftJsonObject(await file.text(), file.name)
    const inspection = inspectAdvancementDocument(document)
    if (inspection.error) throw new Error(`${file.name}: ${inspection.error}`)

    await saveSourceFile(database, importId, 'advancements', file)
    getPlayer(players, importId, uuid).advancementFiles += 1

    const advancements: AdvancementRecord[] = []
    const criteria: AdvancementCriterionRecord[] = []
    for (const entry of inspection.entries) {
      advancements.push({
        id: createId(importId, uuid, entry.advancement),
        importId,
        uuid,
        advancement: entry.advancement,
        kind: entry.kind,
        completed: entry.completed,
        criteria: entry.criteria,
      })
      for (const [criterion, value] of Object.entries(entry.criteria)) {
        criteria.push({
          id: createId(importId, uuid, entry.advancement, criterion),
          importId,
          uuid,
          advancement: entry.advancement,
          criterion,
          value,
        })
      }
    }

    await writeBatches(database, 'advancements', advancements)
    await writeBatches(database, 'advancementCriteria', criteria)
    summary.advancementEntries += advancements.length
    summary.advancementCriteria += criteria.length
    summary.sourceFiles += 1
    fileCompleted()
  }
}

async function importLogs(
  database: IDBDatabase,
  importId: string,
  files: File[],
  observations: PlayerIdentityObservations,
  events: SessionEventInput[],
  summary: LocalImportSummary,
  report: ProgressReporter,
  fileCompleted: () => void,
): Promise<void> {
  for (const [fileIndex, file] of files.entries()) {
    report(`Importing server log: ${file.name}`)
    await saveSourceFile(database, importId, 'logs', file)
    const sourceFile = getLogFilePath(file)
    let batch: LogEventRecord[] = []

    const analysis = await processMinecraftLogFile(file, {
      name: file.name,
      path: sourceFile,
      lastModified: file.lastModified,
    }, true, async (line) => {
      const identity = getLogUuidNamePair(line.message)
      if (identity) {
        observeName(observations, identity.uuid, identity.name)
        observations.displayNames.set(normalizePlayerName(identity.name), identity.name)
      }
      if (line.player) {
        observations.displayNames.set(normalizePlayerName(line.player), line.player)
      }
      if (line.lineNumber > 0 && line.lineNumber % 5000 === 0) {
        report(`Reading ${file.name}: ${line.lineNumber.toLocaleString()} lines processed.`)
      }
      if (!line.player || !line.eventType) return

      const id = createId(importId, String(fileIndex), String(line.lineNumber))
      const event: SessionEventInput = {
        id,
        player: line.player,
        eventType: line.eventType,
        timestamp: line.timestamp,
        timestampEstimated: line.timestampEstimated,
        order: events.length,
        message: line.message,
        sourceFile,
        lineNumber: line.lineNumber,
      }
      events.push(event)
      batch.push({
        id,
        importId,
        sourceFile,
        lineNumber: line.lineNumber,
        player: line.player,
        playerKey: normalizePlayerName(line.player),
        eventType: line.eventType,
        message: line.message,
        date: line.date,
        time: line.time,
        timestamp: line.timestamp,
        timestampEstimated: line.timestampEstimated,
        level: line.level,
      })
      if (batch.length >= BATCH_SIZE) {
        await writeBatch(database, 'logEvents', batch)
        batch = []
      }
    })

    if (analysis.recognizedEntries === 0) {
      throw new Error(`${file.name}: No recognisable Minecraft server log entries were found.`)
    }

    await writeBatch(database, 'logEvents', batch)
    summary.logEntries += analysis.lineCount
    summary.sourceFiles += 1
    fileCompleted()
  }
}

export async function importMinecraftData(
  selection: ImportSelection,
  onProgress?: (progress: ImportProgress) => void,
): Promise<PreparedImportResult> {
  if (selection.statistics.length === 0) {
    throw new Error('Select a valid Statistics folder before importing.')
  }

  const logFiles = selection.logs.filter(isSupportedLogArchive).sort(compareLogFiles)
  const importId = crypto.randomUUID()
  const database = await openDatabase()
  const createdAt = Date.now()
  const summary = emptySummary(importId)
  const totalFiles = selection.statistics.length + selection.advancements.length + logFiles.length
  const players = new Map<string, PlayerRecord>()
  const events: SessionEventInput[] = []
  const observations: PlayerIdentityObservations = {
    namesByUuid: new Map(),
    uuidsByName: new Map(),
    displayNames: new Map(),
  }
  let completedFiles = 0

  const report: ProgressReporter = (message) => onProgress?.({
    message,
    processedRecords: summary.statisticsEntries + summary.advancementEntries +
      summary.advancementCriteria + summary.logEntries,
    totalFiles,
    completedFiles,
  })
  const fileCompleted = () => { completedFiles += 1 }

  try {
    await writeBatch(database, 'imports', [{
      ...summary,
      createdAt,
      completedAt: null,
      status: 'importing',
    } satisfies ImportManifest])

    await importStatistics(database, importId, selection.statistics, players, summary, report, fileCompleted)
    await importAdvancements(database, importId, selection.advancements, players, summary, report, fileCompleted)
    await importLogs(database, importId, logFiles, observations, events, summary, report, fileCompleted)

    report('Matching player logins and logouts...')
    const sessionResult = reconstructPlayerSessions(importId, events)
    await writeBatches(database, 'sessions', sessionResult.sessions)

    const playerRecords = [...players.values()]
    matchObservedPlayerNames(playerRecords, observations)
    await writeBatch(database, 'players', playerRecords)

    const names = availableNames(playerRecords, observations)
    const unmatchedPlayers: UnmatchedPlayerIdentity[] = playerRecords
      .filter((player) => !player.playerName)
      .map((player) => ({ uuid: player.uuid, suggestedNames: names }))

    Object.assign(summary, {
      playerCount: playerRecords.length,
      logEventCount: events.length,
      sessionCount: sessionResult.sessions.length,
      matchedSessions: sessionResult.matchedSessions,
      openSessions: sessionResult.openSessions,
      unmatchedJoins: sessionResult.unmatchedJoins,
      unmatchedLeaves: sessionResult.unmatchedLeaves,
      invalidDurationSessions: sessionResult.invalidDurationSessions,
    })

    await writeBatch(database, 'imports', [{
      ...summary,
      createdAt,
      completedAt: null,
      status: 'matching',
    } satisfies ImportManifest])

    report(unmatchedPlayers.length
      ? `Found ${unmatchedPlayers.length} player UUIDs that need a name assignment.`
      : 'Player names were matched locally. Preparing page analysis...')

    return { summary, unmatchedPlayers, availablePlayerNames: names }
  } catch (error) {
    try {
      await removeImportData(database, importId)
    } catch {
      // Keep the original import error.
    }
    throw error
  } finally {
    database.close()
  }
}
