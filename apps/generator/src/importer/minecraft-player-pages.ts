import { generatePlayerPageData } from '../analyzer/player-page-generator'
import type { PlayerPageIdentity } from '../../../../packages/schemas/src/pages'
import { normalizePlayerName } from './minecraft-log-parser'
import {
  getRecordsByIndex,
  openDatabase,
  writeBatch,
  writeBatches,
} from './indexed-db'
import type {
  ImportProgress,
  LocalImportSummary,
  LogEventRecord,
  PlayerNameAssignments,
  PlayerRecord,
  StoredImportSummary,
} from './database-types'

type ImportManifest = StoredImportSummary

function resolvePlayerNames(players: PlayerRecord[], assignments: PlayerNameAssignments): PlayerRecord[] {
  const owners = new Map<string, string>()
  return players.map((player) => {
    const playerName = assignments[player.uuid]?.trim() || player.playerName?.trim() || ''
    if (!playerName) throw new Error(`Please assign a player name to UUID ${player.uuid}.`)
    if (playerName.length > 32) throw new Error(`The player name for UUID ${player.uuid} is too long.`)

    const key = normalizePlayerName(playerName)
    const owner = owners.get(key)
    if (owner && owner !== player.uuid) {
      throw new Error(`The name "${playerName}" is assigned to more than one UUID. Each UUID must have a unique player name.`)
    }
    owners.set(key, player.uuid)
    return { ...player, playerName }
  })
}

function getPageIdentities(players: PlayerRecord[], events: LogEventRecord[]): PlayerPageIdentity[] {
  const identities = new Map<string, PlayerPageIdentity>()
  const knownNames = new Set<string>()

  for (const player of players) {
    const name = player.playerName?.trim() || null
    identities.set(`uuid:${player.uuid}`, { key: `uuid:${player.uuid}`, uuid: player.uuid, name })
    if (name) knownNames.add(normalizePlayerName(name))
  }
  for (const event of events) {
    const normalized = normalizePlayerName(event.player)
    const key = `name:${normalized}`
    if (!knownNames.has(normalized) && !identities.has(key)) {
      identities.set(key, { key, uuid: null, name: event.player })
    }
  }
  return [...identities.values()]
}

export async function completePlayerMatching(
  importId: string,
  assignments: PlayerNameAssignments,
  onProgress?: (progress: ImportProgress) => void,
): Promise<LocalImportSummary> {
  const database = await openDatabase()
  try {
    const imports = await getRecordsByIndex<ImportManifest>(database, 'imports', 'byCreatedAt', IDBKeyRange.lowerBound(0))
    const manifest = imports.find((item) => item.importId === importId)
    if (!manifest || manifest.status !== 'matching') {
      throw new Error('The pending import could not be found or is already complete.')
    }

    const players = await getRecordsByIndex<PlayerRecord>(database, 'players', 'byImportId', importId)
    if (players.length === 0) throw new Error('No UUID-based players were found for this import.')
    const resolvedPlayers = resolvePlayerNames(players, assignments)
    await writeBatch(database, 'players', resolvedPlayers)

    const events = await getRecordsByIndex<LogEventRecord>(database, 'logEvents', 'byImportId', importId)
    const identities = getPageIdentities(resolvedPlayers, events)
    onProgress?.({
      message: `Generating page data for ${identities.length} player identities...`,
      processedRecords: 0,
      totalFiles: manifest.sourceFiles,
      completedFiles: manifest.sourceFiles,
    })

    const pages = await generatePlayerPageData(database, importId, identities, (completed, total, identity) => {
      onProgress?.({
        message: `Generating pages for ${identity.name ?? identity.uuid}: ${completed} of ${total} identities completed.`,
        processedRecords: completed,
        totalFiles: total,
        completedFiles: completed,
      })
    })
    await writeBatches(database, 'pageData', pages)

    const summary: LocalImportSummary = {
      ...manifest,
      pagePlayerCount: identities.length,
      generatedPageCount: pages.length,
    }
    await writeBatch(database, 'imports', [{
      ...summary,
      createdAt: manifest.createdAt,
      completedAt: Date.now(),
      status: 'complete',
    } satisfies ImportManifest])

    onProgress?.({
      message: `Analysis complete. Generated ${pages.length.toLocaleString()} page datasets for ${identities.length.toLocaleString()} player identities.`,
      processedRecords: identities.length,
      totalFiles: identities.length,
      completedFiles: identities.length,
    })
    return summary
  } finally {
    database.close()
  }
}
