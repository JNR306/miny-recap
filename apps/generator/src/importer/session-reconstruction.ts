
export type SessionEventType = 'join' | 'leave'

export interface SessionEventInput {
  id: string
  player: string
  eventType: SessionEventType
  timestamp: number | null
  timestampEstimated: boolean
  order: number
  message: string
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
  matchedSessions: number
  openSessions: number
  unmatchedLeaves: number
  deduplicatedEvents: number
}

function getEventSource(event: SessionEventInput): 'paper' | 'velocity' | 'bungee' | 'other' {
  if (/(?:joined the game|left the game)/i.test(event.message)) return 'paper'
  if (/\[connected player\]/i.test(event.message)) return 'velocity'
  if (/InitialHandler|disconnected with:/i.test(event.message)) return 'bungee'
  return 'other'
}

function getEventPriority(event: SessionEventInput): number {
  const source = getEventSource(event)
  if (source === 'paper') return 3
  if (source === 'velocity') return 2
  if (source === 'bungee') return 1
  return 0
}

function compareEvents(
  a: SessionEventInput,
  b: SessionEventInput,
  useTimestamps: boolean,
): number {
  if (useTimestamps && a.timestamp !== null && b.timestamp !== null) {
    return a.timestamp - b.timestamp || a.order - b.order
  }

  return a.order - b.order
}

function deduplicateEvents(events: SessionEventInput[]): {
  events: SessionEventInput[]
  removed: number
} {
  const useTimestamps = events.every((event) => event.timestamp !== null)
  const sorted = [...events].sort((a, b) => compareEvents(a, b, useTimestamps))
  const result: SessionEventInput[] = []
  const lastByPlayerAndType = new Map<string, number>()
  let removed = 0

  for (const event of sorted) {
    const key = `${event.player.toLowerCase()}:${event.eventType}`
    const previousIndex = lastByPlayerAndType.get(key)
    const previous = previousIndex === undefined ? undefined : result[previousIndex]

    if (
      previous &&
      previous.timestamp !== null &&
      event.timestamp !== null &&
      getEventSource(previous) !== getEventSource(event) &&
      getEventSource(previous) !== 'other' &&
      getEventSource(event) !== 'other' &&
      Math.abs(event.timestamp - previous.timestamp) <= 3_000
    ) {
      removed += 1

      if (getEventPriority(event) > getEventPriority(previous)) {
        result[previousIndex!] = event
      }

      continue
    }

    lastByPlayerAndType.set(key, result.length)
    result.push(event)
  }

  return {
    events: result.sort((a, b) => compareEvents(a, b, useTimestamps)),
    removed,
  }
}

export function reconstructPlayerSessions(
  importId: string,
  inputEvents: SessionEventInput[],
): SessionReconstructionResult {
  const { events, removed } = deduplicateEvents(inputEvents)
  const sessions: PlayerSessionRecord[] = []
  const activeSessions = new Map<string, PlayerSessionRecord>()
  let matchedSessions = 0
  let unmatchedLeaves = 0

  for (const event of events) {
    const playerKey = event.player.toLowerCase()

    if (event.eventType === 'join') {
      const session: PlayerSessionRecord = {
        id: JSON.stringify([importId, 'session', event.id]),
        importId,
        uuid: null,
        playerName: event.player,
        playerKey,
        joinedAt: event.timestamp,
        leftAt: null,
        durationMs: null,
        joinEventId: event.id,
        leaveEventId: null,
        joinedAtEstimated: event.timestampEstimated,
        leftAtEstimated: null,
        status: 'open',
      }

      sessions.push(session)
      activeSessions.set(playerKey, session)
      continue
    }

    const activeSession = activeSessions.get(playerKey)

    if (!activeSession) {
      unmatchedLeaves += 1
      continue
    }

    if (
      activeSession.joinedAt !== null &&
      event.timestamp !== null &&
      event.timestamp < activeSession.joinedAt
    ) {
      unmatchedLeaves += 1
      continue
    }

    activeSession.leftAt = event.timestamp
    activeSession.leaveEventId = event.id
    activeSession.leftAtEstimated = event.timestampEstimated
    activeSession.durationMs =
      activeSession.joinedAt !== null && event.timestamp !== null
        ? event.timestamp - activeSession.joinedAt
        : null
    activeSession.status = 'complete'

    activeSessions.delete(playerKey)
    matchedSessions += 1
  }

  return {
    sessions,
    matchedSessions,
    openSessions: sessions.length - matchedSessions,
    unmatchedLeaves,
    deduplicatedEvents: removed,
  }
}
