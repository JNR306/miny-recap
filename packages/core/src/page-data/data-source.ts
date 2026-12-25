import type {
  PlayerAdvancementRecord,
  PlayerLogEventRecord,
  PlayerSessionRecord,
  PlayerStatisticRecord,
  PlayerPageIdentity,
} from '../../../schemas/src/pages'

export interface PlayerPageContext extends PlayerPageIdentity {
  importId: string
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
