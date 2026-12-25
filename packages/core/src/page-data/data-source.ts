
import type {
  PlayerAdvancementRecord,
  PlayerLogEventRecord,
  PlayerSessionRecord,
  PlayerStatisticRecord,
} from '../../../schemas/src/pages'

export interface PlayerPageContext {
  importId: string
  playerUuid: string
  playerName: string
}

export interface PlayerPageDataSource {
  getPlayerStatistics(
    importId: string,
    playerUuid: string,
  ): Promise<PlayerStatisticRecord[]>

  getPlayerAdvancements(
    importId: string,
    playerUuid: string,
  ): Promise<PlayerAdvancementRecord[]>

  getPlayerSessions(
    importId: string,
    playerName: string,
  ): Promise<PlayerSessionRecord[]>

  getPlayerLogEvents(
    importId: string,
    playerName: string,
  ): Promise<PlayerLogEventRecord[]>
}
