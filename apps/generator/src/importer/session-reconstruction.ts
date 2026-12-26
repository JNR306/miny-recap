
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
  rejectedOutOfOrderSessions: number
  deduplicatedEvents: number
}

type DiagnosticType =
  | 'out-of-order-session'
  | 'unmatched-join'
  | 'superseded-join'
  | 'unmatched-leave'

interface SessionDiagnostic {
  type: DiagnosticType
  player: string
  reason: string
  event: SessionEventInput
  relatedEvent?: SessionEventInput
  durationMs?: number
}

function normalizePlayerKey(player: string): string {
  return player.trim().toLocaleLowerCase('en-US')
}

function sortPlayerEvents(
  events: SessionEventInput[],
): SessionEventInput[] {
  return [...events].sort((a, b) => a.order - b.order)
}

function createSession(
  importId: string,
  event: SessionEventInput,
): PlayerSessionRecord {
  return {
    id: JSON.stringify([importId, 'session', event.id]),
    importId,
    uuid: null,
    playerName: event.player,
    playerKey: normalizePlayerKey(event.player),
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

function getEventLocation(event: SessionEventInput): string {
  if (event.sourceFile && event.lineNumber !== undefined) {
    return `${event.sourceFile}:${event.lineNumber}`
  }

  if (event.sourceFile) {
    return event.sourceFile
  }

  try {
    const parts: unknown = JSON.parse(event.id)

    if (Array.isArray(parts) && parts.length >= 3) {
      const fileIndex = String(parts[parts.length - 2])
      const lineNumber = String(parts[parts.length - 1])

      if (/^\d+$/.test(fileIndex) && /^\d+$/.test(lineNumber)) {
        return `log file #${Number(fileIndex) + 1}, line ${lineNumber}`
      }
    }
  } catch {
    // Fall back to the event ID below.
  }

  return `event ID: ${event.id}`
}

function formatTimestamp(timestamp: number | null): string {
  if (timestamp === null || !Number.isFinite(timestamp)) {
    return 'unknown'
  }

  const date = new Date(timestamp)

  if (!Number.isFinite(date.getTime())) {
    return `invalid (${timestamp})`
  }

  return date.toISOString()
}

function getEventDiagnosticData(event: SessionEventInput) {
  return {
    player: event.player,
    eventType: event.eventType,
    location: getEventLocation(event),
    timestamp: formatTimestamp(event.timestamp),
    timestampRaw: event.timestamp,
    timestampEstimated: event.timestampEstimated,
    order: event.order,
    message: event.message,
    eventId: event.id,
  }
}

function printSessionDiagnostics(
  diagnostics: SessionDiagnostic[],
  result: Omit<SessionReconstructionResult, 'sessions'>,
): void {
  if (diagnostics.length === 0) return

  const counts = {
    outOfOrderSessions: diagnostics.filter(
      (item) => item.type === 'out-of-order-session',
    ).length,
    unmatchedJoins: diagnostics.filter(
      (item) =>
        item.type === 'unmatched-join' ||
        item.type === 'superseded-join',
    ).length,
    unmatchedLeaves: diagnostics.filter(
      (item) => item.type === 'unmatched-leave',
    ).length,
  }

  console.groupCollapsed(
    `[Miny Recap] Session diagnostics: ${diagnostics.length} entries`,
  )

  console.log('Reconstruction summary:', result)
  console.table(counts)

  for (const diagnostic of diagnostics) {
    console.groupCollapsed(
      `[${diagnostic.type}] ${diagnostic.player}: ${diagnostic.reason}`,
    )

    console.warn('Problem:', diagnostic.reason)

    console.log(
      'Event:',
      getEventDiagnosticData(diagnostic.event),
    )

    if (diagnostic.relatedEvent) {
      console.log(
        'Related event:',
        getEventDiagnosticData(diagnostic.relatedEvent),
      )
    }

    if (diagnostic.durationMs !== undefined) {
      console.log('Calculated duration:', {
        milliseconds: diagnostic.durationMs,
        hours: diagnostic.durationMs / (60 * 60 * 1000),
      })
    }

    console.groupEnd()
  }

  console.groupEnd()
}

export function reconstructPlayerSessions(
  importId: string,
  inputEvents: SessionEventInput[],
): SessionReconstructionResult {
  const eventsByPlayer = new Map<string, SessionEventInput[]>()

  for (const event of inputEvents) {
    const playerKey = normalizePlayerKey(event.player)

    if (!playerKey) continue

    const playerEvents = eventsByPlayer.get(playerKey) ?? []

    playerEvents.push(event)
    eventsByPlayer.set(playerKey, playerEvents)
  }

  const sessions: PlayerSessionRecord[] = []
  const diagnostics: SessionDiagnostic[] = []

  let joins = 0
  let leaves = 0
  let matchedSessions = 0
  let unmatchedJoins = 0
  let unmatchedLeaves = 0
  let rejectedOutOfOrderSessions = 0

  for (const playerEvents of eventsByPlayer.values()) {
    const orderedEvents = sortPlayerEvents(playerEvents)

    let activeSession: PlayerSessionRecord | null = null
    let activeJoinEvent: SessionEventInput | null = null

    for (const event of orderedEvents) {
      if (event.eventType === 'join') {
        joins += 1

        if (activeSession && activeJoinEvent) {
          unmatchedJoins += 1

          diagnostics.push({
            type: 'superseded-join',
            player: activeJoinEvent.player,
            reason:
              'Another join occurred before a matching leave. The previous session remains open.',
            event: activeJoinEvent,
            relatedEvent: event,
          })
        }

        activeSession = createSession(importId, event)
        activeJoinEvent = event

        sessions.push(activeSession)

        continue
      }

      leaves += 1

      if (!activeSession || !activeJoinEvent) {
        unmatchedLeaves += 1

        diagnostics.push({
          type: 'unmatched-leave',
          player: event.player,
          reason:
            'A leave occurred without a preceding unmatched join.',
          event,
        })

        continue
      }

      const joinedAt = activeSession.joinedAt
      const leftAt = event.timestamp

      const duration =
        joinedAt !== null && leftAt !== null
          ? leftAt - joinedAt
          : null

      if (duration !== null && duration < 0) {
        rejectedOutOfOrderSessions += 1

        diagnostics.push({
          type: 'out-of-order-session',
          player: event.player,
          reason:
            'The leave follows the join in archive order, but its timestamp is earlier. The session remains matched; its duration is unavailable.',
          event: activeJoinEvent,
          relatedEvent: event,
          durationMs: duration,
        })
      }

      // There is deliberately no maximum session duration.
      // Sessions longer than 24 hours remain valid.
      activeSession.leftAt = leftAt
      activeSession.leaveEventId = event.id
      activeSession.leftAtEstimated = event.timestampEstimated

      activeSession.durationMs =
        duration !== null && duration >= 0
          ? duration
          : null

      activeSession.status = 'complete'

      activeSession = null
      activeJoinEvent = null

      matchedSessions += 1
    }

    if (activeSession && activeJoinEvent) {
      unmatchedJoins += 1

      diagnostics.push({
        type: 'unmatched-join',
        player: activeJoinEvent.player,
        reason:
          'The selected archives ended without a subsequent leave for this join.',
        event: activeJoinEvent,
      })
    }
  }

  sessions.sort(
    (a, b) =>
      (a.joinedAt ?? 0) - (b.joinedAt ?? 0) ||
      a.playerKey.localeCompare(b.playerKey),
  )

  const result: SessionReconstructionResult = {
    sessions,
    joins,
    leaves,
    matchedSessions,
    openSessions: sessions.filter(
      (session) => session.status === 'open',
    ).length,
    unmatchedJoins,
    unmatchedLeaves,
    rejectedOutOfOrderSessions,
    deduplicatedEvents: 0,
  }

  printSessionDiagnostics(diagnostics, {
    joins,
    leaves,
    matchedSessions,
    openSessions: result.openSessions,
    unmatchedJoins,
    unmatchedLeaves,
    rejectedOutOfOrderSessions,
    deduplicatedEvents: 0,
  })

  return result
}
