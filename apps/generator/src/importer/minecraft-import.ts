
import { generatePlayerPageData } from '../analyzer/player-page-generator'

import {
  getMinecraftPlayerUuid,
  inspectAdvancementDocument,
  inspectStatisticsDocument,
  parseMinecraftJsonObject,
} from './minecraft-data-files'

import type { PlayerPageIdentity } from '../../../../packages/schemas/src/pages'

import {
  compareLogFiles,
  getLogFilePath,
  getLogUuidNamePair,
  isLatestLogFile,
  normalizePlayerName,
  processMinecraftLogFile,
} from './minecraft-log-parser'

import {
  BATCH_SIZE,
  createId,
  getRecordsByIndex,
  openDatabase,
  removeImportData,
  writeBatch,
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
  PlayerNameAssignments,
  PlayerRecord,
  PreparedImportResult,
  SourceFileRecord,
  StatisticRecord,
  StoredImportSummary,
  UnmatchedPlayerIdentity,
} from './database-types'

type ImportRecord = StoredImportSummary

function getPlayerUuid(file: File): string {
  const uuid = getMinecraftPlayerUuid(file.name)

  if (!uuid) {
    throw new Error(
      `Could not determine a valid player UUID from ${file.name}.`,
    )
  }

  return uuid
}

function createPlayerRecord(
  players: Map<string, PlayerRecord>,
  importId: string,
  uuid: string,
): PlayerRecord {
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
  type: 'statistics' | 'advancements' | 'logs',
  file: File,
): Promise<void> {
  const path = getLogFilePath(file)

  const record: SourceFileRecord = {
    id: createId(importId, type, path),
    importId,
    type,
    name: file.name,
    path,
    size: file.size,
    lastModified: file.lastModified,
    compressed:
      type === 'logs' && file.name.toLowerCase().endsWith('.gz'),
    blob: file.slice(0, file.size, file.type),
  }

  await writeBatch(database, 'sourceFiles', [record])
}

function addUuidNameObservation(
  uuidToNames: Map<string, Map<string, string>>,
  nameToUuids: Map<string, Set<string>>,
  uuid: string,
  name: string,
): void {
  const normalizedName = normalizePlayerName(name)

  if (!normalizedName) return

  const names =
    uuidToNames.get(uuid) ?? new Map<string, string>()

  names.set(normalizedName, name.trim())
  uuidToNames.set(uuid, names)

  const uuids =
    nameToUuids.get(normalizedName) ?? new Set<string>()

  uuids.add(uuid)
  nameToUuids.set(normalizedName, uuids)
}

function createUniqueAutomaticMatches(
  players: PlayerRecord[],
  uuidToNames: Map<string, Map<string, string>>,
  nameToUuids: Map<string, Set<string>>,
): void {
  for (const player of players) {
    const observedNames = uuidToNames.get(player.uuid)

    if (!observedNames || observedNames.size !== 1) continue

    const [normalizedName, displayName] = [
      ...observedNames.entries(),
    ][0]!

    const observedUuids = nameToUuids.get(normalizedName)

    // Only assign a name when the logs associate it with exactly one UUID.
    if (
      observedUuids?.size === 1 &&
      observedUuids.has(player.uuid)
    ) {
      player.playerName = displayName
    }
  }
}

function createPageIdentities(
  players: PlayerRecord[],
  events: LogEventRecord[],
): PlayerPageIdentity[] {
  const identities = new Map<string, PlayerPageIdentity>()
  const matchedNameKeys = new Set<string>()

  for (const player of players) {
    const name = player.playerName?.trim() || null

    identities.set(`uuid:${player.uuid}`, {
      key: `uuid:${player.uuid}`,
      uuid: player.uuid,
      name,
    })

    if (name) {
      matchedNameKeys.add(normalizePlayerName(name))
    }
  }

  for (const event of events) {
    const playerKey = normalizePlayerName(event.player)
    const identityKey = `name:${playerKey}`

    if (
      !matchedNameKeys.has(playerKey) &&
      !identities.has(identityKey)
    ) {
      identities.set(identityKey, {
        key: identityKey,
        uuid: null,
        name: event.player,
      })
    }
  }

  return [...identities.values()]
}

function createEmptyImportSummary(
  importId: string,
): LocalImportSummary {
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
    unmatchedLeaves: 0,
    deduplicatedEvents: 0,
    sourceFiles: 0,
  }
}

export async function importMinecraftData(
  selection: ImportSelection,
  onProgress?: (progress: ImportProgress) => void,
): Promise<PreparedImportResult> {
  if (selection.statistics.length === 0) {
    throw new Error(
      'Select a valid Statistics folder before importing.',
    )
  }

  // latest.log is deliberately excluded from the complete archive history.
  const logFiles = selection.logs
    .filter((file) => !isLatestLogFile(file))
    .sort(compareLogFiles)

  const database = await openDatabase()
  const importId = crypto.randomUUID()

  const totalFiles =
    selection.statistics.length +
    selection.advancements.length +
    logFiles.length

  const createdAt = Date.now()

  const manifest: ImportRecord = {
    ...createEmptyImportSummary(importId),
    createdAt,
    completedAt: null,
    status: 'importing',
  }

  const players = new Map<string, PlayerRecord>()
  const sessionEvents: SessionEventInput[] = []

  const uuidToNames = new Map<string, Map<string, string>>()
  const nameToUuids = new Map<string, Set<string>>()
  const observedPlayerNames = new Map<string, string>()

  let statisticsEntries = 0
  let advancementEntries = 0
  let advancementCriteria = 0
  let logEntries = 0
  let sourceFiles = 0
  let completedFiles = 0
  let sessionEventOrder = 0

  const report = (message: string) => {
    onProgress?.({
      message,
      processedRecords:
        statisticsEntries +
        advancementEntries +
        advancementCriteria +
        logEntries,
      totalFiles,
      completedFiles,
    })
  }

  try {
    await writeBatch(database, 'imports', [manifest])

    for (const file of selection.statistics) {
      report(`Importing statistics: ${file.name}`)

      const uuid = getPlayerUuid(file)
      const root = parseMinecraftJsonObject(
        await file.text(),
        file.name,
      )

      const inspection = inspectStatisticsDocument(root)

      if (inspection.error) {
        throw new Error(`${file.name}: ${inspection.error}`)
      }

      await saveSourceFile(
        database,
        importId,
        'statistics',
        file,
      )

      sourceFiles += 1

      createPlayerRecord(players, importId, uuid).statisticsFiles += 1

      let batch: StatisticRecord[] = []

      for (const entry of inspection.entries) {
        batch.push({
          id: createId(
            importId,
            uuid,
            entry.category,
            entry.statistic,
          ),
          importId,
          uuid,
          category: entry.category,
          statistic: entry.statistic,
          value: entry.value,
        })

        statisticsEntries += 1

        if (batch.length >= BATCH_SIZE) {
          await writeBatch(database, 'statistics', batch)
          batch = []
        }
      }

      await writeBatch(database, 'statistics', batch)

      completedFiles += 1

      report(
        `Imported statistics file ${completedFiles} of ${totalFiles}.`,
      )
    }

    for (const file of selection.advancements) {
      report(`Importing advancements: ${file.name}`)

      const uuid = getPlayerUuid(file)
      const root = parseMinecraftJsonObject(
        await file.text(),
        file.name,
      )

      const inspection = inspectAdvancementDocument(root)

      if (inspection.error) {
        throw new Error(`${file.name}: ${inspection.error}`)
      }

      await saveSourceFile(
        database,
        importId,
        'advancements',
        file,
      )

      sourceFiles += 1

      createPlayerRecord(
        players,
        importId,
        uuid,
      ).advancementFiles += 1

      let advancementBatch: AdvancementRecord[] = []
      let criteriaBatch: AdvancementCriterionRecord[] = []

      for (const entry of inspection.entries) {
        advancementBatch.push({
          id: createId(
            importId,
            uuid,
            entry.advancement,
          ),
          importId,
          uuid,
          advancement: entry.advancement,
          kind: entry.kind,
          completed: entry.completed,
          criteria: entry.criteria,
        })

        advancementEntries += 1

        for (const [criterion, criterionValue] of Object.entries(
          entry.criteria,
        )) {
          criteriaBatch.push({
            id: createId(
              importId,
              uuid,
              entry.advancement,
              criterion,
            ),
            importId,
            uuid,
            advancement: entry.advancement,
            criterion,
            value: criterionValue,
          })

          advancementCriteria += 1

          if (criteriaBatch.length >= BATCH_SIZE) {
            await writeBatch(
              database,
              'advancementCriteria',
              criteriaBatch,
            )

            criteriaBatch = []
          }
        }

        if (advancementBatch.length >= BATCH_SIZE) {
          await writeBatch(
            database,
            'advancements',
            advancementBatch,
          )

          advancementBatch = []
        }
      }

      await writeBatch(
        database,
        'advancements',
        advancementBatch,
      )

      await writeBatch(
        database,
        'advancementCriteria',
        criteriaBatch,
      )

      completedFiles += 1

      report(
        `Imported advancements file ${completedFiles} of ${totalFiles}.`,
      )
    }

    // Process only dated archive files in chronological archive order.
    for (const [fileIndex, file] of logFiles.entries()) {
      report(`Importing server log: ${file.name}`)

      await saveSourceFile(database, importId, 'logs', file)

      sourceFiles += 1

      const sourceFile = getLogFilePath(file)
      let eventBatch: LogEventRecord[] = []

      const analysis = await processMinecraftLogFile(
        file,
        {
          name: file.name,
          lastModified: file.lastModified,
          path: sourceFile,
        },
        file.name.toLowerCase().endsWith('.gz'),
        async (line) => {
          const uuidNamePair = getLogUuidNamePair(line.message)

          if (uuidNamePair) {
            addUuidNameObservation(
              uuidToNames,
              nameToUuids,
              uuidNamePair.uuid,
              uuidNamePair.name,
            )

            observedPlayerNames.set(
              normalizePlayerName(uuidNamePair.name),
              uuidNamePair.name,
            )
          }

          if (line.player) {
            observedPlayerNames.set(
              normalizePlayerName(line.player),
              line.player,
            )
          }

          // The parser only supplies actual "joined the game" and
          // "left the game" events here.
          if (line.player && line.eventType) {
            const logId = createId(
              importId,
              String(fileIndex),
              String(line.lineNumber),
            )

            const sessionEvent: SessionEventInput = {
              id: logId,
              player: line.player,
              eventType: line.eventType,
              timestamp: line.timestamp,
              timestampEstimated: line.timestampEstimated,
              order: sessionEventOrder,
              message: line.message,
              sourceFile,
              lineNumber: line.lineNumber,
            }

            sessionEvents.push(sessionEvent)
            sessionEventOrder += 1

            eventBatch.push({
              id: logId,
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

            if (eventBatch.length >= BATCH_SIZE) {
              await writeBatch(
                database,
                'logEvents',
                eventBatch,
              )

              eventBatch = []
            }
          }

          if (
            line.lineNumber > 0 &&
            line.lineNumber % 5000 === 0
          ) {
            report(
              `Reading ${file.name}: ${line.lineNumber.toLocaleString()} lines processed.`,
            )
          }
        },
      )

      if (analysis.recognizedEntries === 0) {
        throw new Error(
          `${file.name}: No recognisable Minecraft server log entries were found.`,
        )
      }

      await writeBatch(database, 'logEvents', eventBatch)

      logEntries += analysis.lineCount

      completedFiles += 1

      report(
        `Imported log file ${completedFiles} of ${totalFiles}.`,
      )
    }

    report('Matching player logins and logouts...')

    const sessionResult = reconstructPlayerSessions(
      importId,
      sessionEvents,
    )

    for (
      let offset = 0;
      offset < sessionResult.sessions.length;
      offset += BATCH_SIZE
    ) {
      await writeBatch(
        database,
        'sessions',
        sessionResult.sessions.slice(
          offset,
          offset + BATCH_SIZE,
        ),
      )
    }

    const playerRecords = [...players.values()]

    createUniqueAutomaticMatches(
      playerRecords,
      uuidToNames,
      nameToUuids,
    )

    await writeBatch(database, 'players', playerRecords)

    const assignedNameKeys = new Set(
      playerRecords
        .map((player) => player.playerName)
        .filter((name): name is string => Boolean(name))
        .map(normalizePlayerName),
    )

    const availablePlayerNames = [
      ...observedPlayerNames.entries(),
    ]
      .filter(
        ([normalizedName]) =>
          !assignedNameKeys.has(normalizedName),
      )
      .map(([, displayName]) => displayName)
      .sort((a, b) => a.localeCompare(b))

    const unmatchedPlayers: UnmatchedPlayerIdentity[] =
      playerRecords
        .filter((player) => !player.playerName)
        .map((player) => ({
          uuid: player.uuid,
          suggestedNames: availablePlayerNames,
        }))

    const summary: LocalImportSummary = {
      importId,
      playerCount: playerRecords.length,
      pagePlayerCount: 0,
      generatedPageCount: 0,
      statisticsEntries,
      advancementEntries,
      advancementCriteria,
      logEntries,
      logEventCount: sessionEvents.length,
      sessionCount: sessionResult.sessions.length,
      matchedSessions: sessionResult.matchedSessions,
      openSessions: sessionResult.openSessions,
      unmatchedLeaves: sessionResult.unmatchedLeaves,
      deduplicatedEvents: sessionResult.deduplicatedEvents,
      sourceFiles,
    }

    await writeBatch(database, 'imports', [
      {
        ...summary,
        createdAt,
        completedAt: null,
        status: 'matching',
      } satisfies ImportRecord,
    ])

    report(
      unmatchedPlayers.length > 0
        ? `Found ${unmatchedPlayers.length} player UUIDs that need a name assignment.`
        : 'Player names were matched locally. Preparing page analysis...',
    )

    return {
      summary,
      unmatchedPlayers,
      availablePlayerNames,
    }
  } catch (error) {
    try {
      await removeImportData(database, importId)
    } catch {
      // Preserve the original import error if cleanup also fails.
    }

    throw error
  } finally {
    database.close()
  }
}

export async function completePlayerMatching(
  importId: string,
  assignments: PlayerNameAssignments,
  onProgress?: (progress: ImportProgress) => void,
): Promise<LocalImportSummary> {
  const database = await openDatabase()

  try {
    const manifests = await getRecordsByIndex<ImportRecord>(
      database,
      'imports',
      'byCreatedAt',
      IDBKeyRange.lowerBound(0),
    )

    const manifest = manifests.find(
      (record) => record.importId === importId,
    )

    if (!manifest || manifest.status !== 'matching') {
      throw new Error(
        'The pending import could not be found or is already complete.',
      )
    }

    const players = await getRecordsByIndex<PlayerRecord>(
      database,
      'players',
      'byImportId',
      importId,
    )

    if (players.length === 0) {
      throw new Error(
        'No UUID-based players were found for this import.',
      )
    }

    const resolvedPlayers = players.map((player) => {
      const assignedName = assignments[player.uuid]

      const playerName =
        assignedName?.trim() ||
        player.playerName?.trim() ||
        ''

      if (!playerName) {
        throw new Error(
          `Please assign a player name to UUID ${player.uuid}.`,
        )
      }

      if (playerName.length > 32) {
        throw new Error(
          `The player name for UUID ${player.uuid} is too long.`,
        )
      }

      return {
        ...player,
        playerName,
      }
    })

    const nameOwners = new Map<string, string>()

    for (const player of resolvedPlayers) {
      const normalizedName = normalizePlayerName(
        player.playerName!,
      )

      const existingUuid = nameOwners.get(normalizedName)

      if (existingUuid && existingUuid !== player.uuid) {
        throw new Error(
          `The name "${player.playerName}" is assigned to more than one UUID. ` +
            'Each UUID must have a unique player name.',
        )
      }

      nameOwners.set(normalizedName, player.uuid)
    }

    await writeBatch(database, 'players', resolvedPlayers)

    const logEvents = await getRecordsByIndex<LogEventRecord>(
      database,
      'logEvents',
      'byImportId',
      importId,
    )

    const pageIdentities = createPageIdentities(
      resolvedPlayers,
      logEvents,
    )

    onProgress?.({
      message:
        `Generating page data for ${pageIdentities.length} player identities...`,
      processedRecords: 0,
      totalFiles: manifest.sourceFiles,
      completedFiles: manifest.sourceFiles,
    })

    const pageRecords = await generatePlayerPageData(
      database,
      importId,
      pageIdentities,
      (completed, total, identity) => {
        onProgress?.({
          message:
            `Generating pages for ${identity.name ?? identity.uuid}: ` +
            `${completed} of ${total} identities completed.`,
          processedRecords: completed,
          totalFiles: total,
          completedFiles: completed,
        })
      },
    )

    for (
      let offset = 0;
      offset < pageRecords.length;
      offset += BATCH_SIZE
    ) {
      await writeBatch(
        database,
        'pageData',
        pageRecords.slice(offset, offset + BATCH_SIZE),
      )
    }

    const summary: LocalImportSummary = {
      ...manifest,
      pagePlayerCount: pageIdentities.length,
      generatedPageCount: pageRecords.length,
    }

    await writeBatch(database, 'imports', [
      {
        ...summary,
        createdAt: manifest.createdAt,
        completedAt: Date.now(),
        status: 'complete',
      } satisfies ImportRecord,
    ])

    onProgress?.({
      message:
        `Analysis complete. Generated ${pageRecords.length.toLocaleString()} page datasets ` +
        `for ${pageIdentities.length.toLocaleString()} player identities.`,
      processedRecords: pageIdentities.length,
      totalFiles: pageIdentities.length,
      completedFiles: pageIdentities.length,
    })

    return summary
  } finally {
    database.close()
  }
}
