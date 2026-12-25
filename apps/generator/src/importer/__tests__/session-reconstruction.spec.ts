
import { describe, expect, it } from 'vitest'

import { reconstructPlayerSessions, type SessionEventInput } from '../session-reconstruction'

const START = Date.parse('2026-12-24T12:00:00Z')

function event(
  id: string,
  player: string,
  eventType: 'join' | 'leave',
  secondsAfterStart: number | null,
  message: string,
  order: number,
): SessionEventInput {
  return {
    id,
    player,
    eventType,
    timestamp: secondsAfterStart === null ? null : START + secondsAfterStart * 1000,
    timestampEstimated: false,
    order,
    message,
  }
}

describe('player session reconstruction', () => {
  it('matches a player join and leave and calculates the duration', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('join-1', 'Steve', 'join', 0, 'Steve joined the game', 0),
      event('leave-1', 'Steve', 'leave', 1_800, 'Steve left the game', 1),
    ])

    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]).toMatchObject({
      playerName: 'Steve',
      joinedAt: START,
      leftAt: START + 1_800_000,
      durationMs: 1_800_000,
      joinEventId: 'join-1',
      leaveEventId: 'leave-1',
      status: 'complete',
    })
    expect(result.matchedSessions).toBe(1)
    expect(result.openSessions).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('deduplicates Paper and Velocity copies and prefers the Paper event', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('velocity-join', 'Steve', 'join', 1, '[connected player] Steve has connected', 0),
      event('paper-join', 'Steve', 'join', 0, 'Steve joined the game', 1),
      event('velocity-leave', 'Steve', 'leave', 1_801, '[connected player] Steve has disconnected', 2),
      event('paper-leave', 'Steve', 'leave', 1_800, 'Steve left the game', 3),
    ])

    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]?.joinEventId).toBe('paper-join')
    expect(result.sessions[0]?.leaveEventId).toBe('paper-leave')
    expect(result.sessions[0]?.durationMs).toBe(1_800_000)
    expect(result.deduplicatedEvents).toBe(2)
  })

  it('keeps a join without a matching leave as an open session', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('join-1', 'Alex', 'join', 0, 'Alex joined the game', 0),
    ])

    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]).toMatchObject({
      playerName: 'Alex',
      leftAt: null,
      durationMs: null,
      status: 'open',
    })
    expect(result.openSessions).toBe(1)
  })

  it('does not assign an unmatched leave to another player', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('alex-leave', 'Alex', 'leave', 100, 'Alex left the game', 0),
      event('bob-join', 'Bob', 'join', 0, 'Bob joined the game', 1),
    ])

    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]?.playerName).toBe('Bob')
    expect(result.sessions[0]?.status).toBe('open')
    expect(result.unmatchedLeaves).toBe(1)
  })

  it('matches names without case sensitivity and supports multiple sessions', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('join-1', 'Steve', 'join', 0, 'Steve joined the game', 0),
      event('leave-1', 'STEVE', 'leave', 60, 'STEVE left the game', 1),
      event('join-2', 'Steve', 'join', 120, 'Steve joined the game', 2),
      event('leave-2', 'Steve', 'leave', 180, 'Steve left the game', 3),
    ])

    expect(result.sessions).toHaveLength(2)
    expect(result.sessions.every((session) => session.status === 'complete')).toBe(true)
    expect(result.sessions.map((session) => session.durationMs)).toEqual([60_000, 60_000])
  })

  it('matches events without timestamps by log order but leaves duration unknown', () => {
    const result = reconstructPlayerSessions('import-1', [
      event('join-1', 'Alex', 'join', null, 'Alex joined the game', 0),
      event('leave-1', 'Alex', 'leave', null, 'Alex left the game', 1),
    ])

    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]).toMatchObject({
      joinedAt: null,
      leftAt: null,
      durationMs: null,
      status: 'complete',
    })
    expect(result.matchedSessions).toBe(1)
  })
})
