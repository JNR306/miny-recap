import { describe, expect, it } from 'vitest'
import {
  reconstructPlayerSessions,
  type SessionEventInput,
} from '../session-reconstruction'

function event(
  id: string,
  player: string,
  eventType: 'join' | 'leave',
  timestamp: number | null,
  order: number,
  message: string,
  timestampEstimated = false,
): SessionEventInput {
  return {
    id,
    player,
    eventType,
    timestamp,
    timestampEstimated,
    order,
    message,
  }
}

describe('player session reconstruction', () => {
  it('pairs a join and leave and calculates the session duration', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0, 'Alex joined the game'),
      event('leave', 'Alex', 'leave', 1_801_000, 1, 'Alex left the game'),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBe(1_800_000)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('processes each player independently when another player has missing timestamps', () => {
    const result = reconstructPlayerSessions('test', [
      event('a-join', 'Alex', 'join', 1_000, 0, 'Alex joined the game'),
      event('b-join', 'Blake', 'join', null, 1, 'Blake joined the game'),
      event('a-leave', 'Alex', 'leave', 1_801_000, 2, 'Alex left the game'),
      event('b-leave', 'Blake', 'leave', null, 3, 'Blake left the game'),
    ])

    expect(result.matchedSessions).toBe(2)

    expect(
      result.sessions.find((session) => session.playerName === 'Alex')
        ?.durationMs,
    ).toBe(1_800_000)

    expect(
      result.sessions.find((session) => session.playerName === 'Blake')
        ?.durationMs,
    ).toBeNull()
  })

  it('uses recorded event order instead of reordering events by timestamps', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 2_000, 0, 'Alex joined the game'),
      event('leave', 'Alex', 'leave', 1_000, 1, 'Alex left the game'),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBeNull()
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('keeps sessions longer than 24 hours matched and preserves their duration', () => {
    const duration = 30 * 60 * 60 * 1000

    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0, 'Alex joined the game'),
      event(
        'leave',
        'Alex',
        'leave',
        1_000 + duration,
        1,
        'Alex left the game',
      ),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBe(duration)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
    expect(result.openSessions).toBe(0)
  })
})
