export type SessionEventType = 'join' | 'leave'

export interface SessionEventInput {
  id: string
  player: string
  eventType: SessionEventType
  timestamp: number | null
  timestampEstimated: boolean
  order: number
  message: string
  sourceFile?: string
  lineNumber?: number
}

export interface PlayerSessionRecord {
  id: string
  importId: string
  uuid: string | null
  playerName: string
  playerKey: string
  joinedAt: number | null
  leftAt: number | null
  durationMs: number | null
  joinEventId: string
  leaveEventId: string | null
  joinedAtEstimated: boolean
  leftAtEstimated: boolean | null
  status: 'complete' | 'open'
}

export interface SessionReconstructionResult {
  sessions: PlayerSessionRecord[]
  joins: number
  leaves: number
  matchedSessions: number
  openSessions: number
  unmatchedJoins: number
  unmatchedLeaves: number
  invalidDurationSessions: number
}

const playerKey = (name: string) => name.trim().toLocaleLowerCase('en-US')

function createSession(importId: string, event: SessionEventInput): PlayerSessionRecord {
  return {
    id: JSON.stringify([importId, 'session', event.id]),
    importId,
    uuid: null,
    playerName: event.player,
    playerKey: playerKey(event.player),
    joinedAt: event.timestamp,
    leftAt: null,
    durationMs: null,
    joinEventId: event.id,
    leaveEventId: null,
    joinedAtEstimated: event.timestampEstimated,
    leftAtEstimated: null,
    status: 'open',
  }
}

export function reconstructPlayerSessions(
  importId: string,
  events: SessionEventInput[],
): SessionReconstructionResult {
  const byPlayer = new Map<string, Array<{ event: SessionEventInput; index: number }>>()
  events.forEach((event, index) => {
    const key = playerKey(event.player)
    if (!key) return
    const list = byPlayer.get(key) ?? []
    list.push({ event, index })
    byPlayer.set(key, list)
  })

  const sessions: PlayerSessionRecord[] = []
  let joins = 0
  let leaves = 0
  let matchedSessions = 0
  let unmatchedJoins = 0
  let unmatchedLeaves = 0
  let invalidDurationSessions = 0

  for (const playerEvents of byPlayer.values()) {
    playerEvents.sort((a, b) => a.event.order - b.event.order || a.index - b.index)
    let active: PlayerSessionRecord | null = null

    for (const { event } of playerEvents) {
      if (event.eventType === 'join') {
        joins += 1
        if (active) unmatchedJoins += 1
        active = createSession(importId, event)
        sessions.push(active)
        continue
      }

      leaves += 1
      if (!active) {
        unmatchedLeaves += 1
        continue
      }

      const joinedAt = active.joinedAt
      const leftAt = event.timestamp
      const sameTimestampBasis = active.joinedAtEstimated === event.timestampEstimated
      const duration = joinedAt !== null && leftAt !== null && sameTimestampBasis
        ? leftAt - joinedAt
        : null

      active.leftAt = leftAt
      active.leaveEventId = event.id
      active.leftAtEstimated = event.timestampEstimated
      active.durationMs = duration !== null && duration >= 0 ? duration : null
      active.status = 'complete'

      if (duration !== null && duration < 0) invalidDurationSessions += 1
      matchedSessions += 1
      active = null
    }

    if (active) unmatchedJoins += 1
  }

  sessions.sort((a, b) =>
    (a.joinedAt ?? 0) - (b.joinedAt ?? 0) || a.playerKey.localeCompare(b.playerKey),
  )

  const openSessions = sessions.filter((session) => session.status === 'open').length
  return {
    sessions,
    joins,
    leaves,
    matchedSessions,
    openSessions,
    unmatchedJoins,
    unmatchedLeaves,
    invalidDurationSessions,
  }
}
