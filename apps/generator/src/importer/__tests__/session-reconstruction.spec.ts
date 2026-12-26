import { describe, expect, it } from 'vitest'
import {
  reconstructPlayerSessions,
  type SessionEventInput,
} from '../session-reconstruction'

type EventType = 'join' | 'leave'

function event(
  id: string,
  player: string,
  eventType: EventType,
  timestamp: number | null,
  order: number,
  timestampEstimated = false,
): SessionEventInput {
  return {
    id,
    player,
    eventType,
    timestamp,
    timestampEstimated,
    order,
    message: `${player} ${eventType === 'join' ? 'joined' : 'left'} the game`,
  }
}

function createSequence(
  sequence: EventType[],
  player = 'Alex',
): SessionEventInput[] {
  return sequence.map((eventType, order) =>
    event(
      `${player}-${eventType}-${order}`,
      player,
      eventType,
      1_000 + order * 1_000,
      order,
    ),
  )
}

function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [Array.from(items)]

  return items.flatMap((item, index) =>
    permutations([
      ...items.slice(0, index),
      ...items.slice(index + 1),
    ]).map((remaining) => [item, ...remaining]),
  )
}

describe('basic player session reconstruction', () => {
  it('pairs one join and one leave', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
      event('leave', 'Alex', 'leave', 1_801_000, 1),
    ])

    expect(result.joins).toBe(1)
    expect(result.leaves).toBe(1)
    expect(result.matchedSessions).toBe(1)
    expect(result.sessions).toHaveLength(1)
    expect(result.sessions[0]?.playerName).toBe('Alex')
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBe(1_800_000)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
    expect(result.openSessions).toBe(0)
  })

  it('keeps a join without a leave as an open session', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
    ])

    expect(result.joins).toBe(1)
    expect(result.leaves).toBe(0)
    expect(result.matchedSessions).toBe(0)
    expect(result.openSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(1)
    expect(result.unmatchedLeaves).toBe(0)
    expect(result.sessions[0]?.status).toBe('open')
  })

  it('counts a leave without a preceding join as unmatched', () => {
    const result = reconstructPlayerSessions('test', [
      event('leave', 'Alex', 'leave', 1_000, 0),
    ])

    expect(result.joins).toBe(0)
    expect(result.leaves).toBe(1)
    expect(result.matchedSessions).toBe(0)
    expect(result.unmatchedLeaves).toBe(1)
    expect(result.openSessions).toBe(0)
    expect(result.sessions).toHaveLength(0)
  })

  it('does not pair events belonging to different players', () => {
    const result = reconstructPlayerSessions('test', [
      event('alex-join', 'Alex', 'join', 1_000, 0),
      event('blake-leave', 'Blake', 'leave', 2_000, 1),
    ])

    expect(result.matchedSessions).toBe(0)
    expect(result.openSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(1)
    expect(result.unmatchedLeaves).toBe(1)
  })

  it('matches player names without case sensitivity', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Steve', 'join', 1_000, 0),
      event('leave', 'steve', 'leave', 61_000, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.playerName).toBe('Steve')
    expect(result.sessions[0]?.durationMs).toBe(60_000)
  })
})

describe('multiple sessions and reconnects', () => {
  it('reconstructs multiple consecutive sessions for one player', () => {
    const result = reconstructPlayerSessions('test', [
      event('join-1', 'Alex', 'join', 1_000, 0),
      event('leave-1', 'Alex', 'leave', 2_000, 1),
      event('join-2', 'Alex', 'join', 3_000, 2),
      event('leave-2', 'Alex', 'leave', 5_000, 3),
    ])

    expect(result.matchedSessions).toBe(2)
    expect(result.sessions).toHaveLength(2)
    expect(result.sessions.every((session) => session.status === 'complete'))
      .toBe(true)
    expect(result.sessions.map((session) => session.durationMs)).toEqual([
      1_000,
      2_000,
    ])
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
    expect(result.openSessions).toBe(0)
  })

  it('retains a superseded open session when another join appears', () => {
    const result = reconstructPlayerSessions('test', [
      event('first-join', 'Alex', 'join', 1_000, 0),
      event('second-join', 'Alex', 'join', 601_000, 1),
      event('leave', 'Alex', 'leave', 1_201_000, 2),
    ])

    expect(result.sessions).toHaveLength(2)
    expect(result.matchedSessions).toBe(1)
    expect(result.openSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(1)
    expect(result.unmatchedLeaves).toBe(0)

    expect(result.sessions[0]?.status).toBe('open')
    expect(result.sessions[0]?.joinEventId).toBe('first-join')

    expect(result.sessions[1]?.status).toBe('complete')
    expect(result.sessions[1]?.joinEventId).toBe('second-join')
    expect(result.sessions[1]?.leaveEventId).toBe('leave')
    expect(result.sessions[1]?.durationMs).toBe(600_000)
  })

  it('keeps an open session after a completed session and a later join', () => {
    const result = reconstructPlayerSessions('test', [
      event('join-1', 'Alex', 'join', 1_000, 0),
      event('leave-1', 'Alex', 'leave', 2_000, 1),
      event('join-2', 'Alex', 'join', 3_000, 2),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions).toHaveLength(2)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[1]?.status).toBe('open')
    expect(result.openSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(1)
  })

  it('does not pair one join with multiple leave events', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
      event('leave-1', 'Alex', 'leave', 2_000, 1),
      event('leave-2', 'Alex', 'leave', 3_000, 2),
      event('leave-3', 'Alex', 'leave', 4_000, 3),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(2)
    expect(result.openSessions).toBe(0)
  })

  it('keeps multiple superseded joins as separate open sessions', () => {
    const result = reconstructPlayerSessions('test', [
      event('join-1', 'Alex', 'join', 1_000, 0),
      event('join-2', 'Alex', 'join', 2_000, 1),
      event('join-3', 'Alex', 'join', 3_000, 2),
    ])

    expect(result.sessions).toHaveLength(3)
    expect(result.sessions.every((session) => session.status === 'open'))
      .toBe(true)
    expect(result.openSessions).toBe(3)
    expect(result.unmatchedJoins).toBe(3)
  })
})

describe('all orderings of two joins and two leaves', () => {
  const cases: Array<{
    name: string
    sequence: EventType[]
    matchedSessions: number
    unmatchedJoins: number
    unmatchedLeaves: number
    openSessions: number
  }> = [
    {
      name: 'join, join, leave, leave',
      sequence: ['join', 'join', 'leave', 'leave'],
      matchedSessions: 1,
      unmatchedJoins: 1,
      unmatchedLeaves: 1,
      openSessions: 1,
    },
    {
      name: 'join, leave, join, leave',
      sequence: ['join', 'leave', 'join', 'leave'],
      matchedSessions: 2,
      unmatchedJoins: 0,
      unmatchedLeaves: 0,
      openSessions: 0,
    },
    {
      name: 'join, leave, leave, join',
      sequence: ['join', 'leave', 'leave', 'join'],
      matchedSessions: 1,
      unmatchedJoins: 1,
      unmatchedLeaves: 1,
      openSessions: 1,
    },
    {
      name: 'leave, join, join, leave',
      sequence: ['leave', 'join', 'join', 'leave'],
      matchedSessions: 1,
      unmatchedJoins: 1,
      unmatchedLeaves: 1,
      openSessions: 1,
    },
    {
      name: 'leave, join, leave, join',
      sequence: ['leave', 'join', 'leave', 'join'],
      matchedSessions: 1,
      unmatchedJoins: 1,
      unmatchedLeaves: 1,
      openSessions: 1,
    },
    {
      name: 'leave, leave, join, join',
      sequence: ['leave', 'leave', 'join', 'join'],
      matchedSessions: 0,
      unmatchedJoins: 2,
      unmatchedLeaves: 2,
      openSessions: 2,
    },
  ]

  it.each(cases)(
    'handles $name',
    ({
      sequence,
      matchedSessions,
      unmatchedJoins,
      unmatchedLeaves,
      openSessions,
    }) => {
      const result = reconstructPlayerSessions(
        'test',
        createSequence(sequence),
      )

      expect(result.matchedSessions).toBe(matchedSessions)
      expect(result.unmatchedJoins).toBe(unmatchedJoins)
      expect(result.unmatchedLeaves).toBe(unmatchedLeaves)
      expect(result.openSessions).toBe(openSessions)
    },
  )
})

describe('event ordering', () => {
  it('uses recorded order instead of input array order', () => {
    const result = reconstructPlayerSessions('test', [
      event('leave', 'Alex', 'leave', 1_801_000, 1),
      event('join', 'Alex', 'join', 1_000, 0),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.durationMs).toBe(1_800_000)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('reconstructs interleaved events from multiple players independently', () => {
    const result = reconstructPlayerSessions('test', [
      event('alex-join', 'Alex', 'join', 1_000, 0),
      event('blake-join', 'Blake', 'join', 2_000, 1),
      event('alex-leave', 'Alex', 'leave', 1_801_000, 2),
      event('blake-leave', 'Blake', 'leave', 1_802_000, 3),
    ])

    expect(result.matchedSessions).toBe(2)

    expect(
      result.sessions.find((session) => session.playerName === 'Alex')
        ?.durationMs,
    ).toBe(1_800_000)

    expect(
      result.sessions.find((session) => session.playerName === 'Blake')
        ?.durationMs,
    ).toBe(1_800_000)
  })

  it('does not let missing timestamps from one player affect another', () => {
    const result = reconstructPlayerSessions('test', [
      event('alex-join', 'Alex', 'join', 1_000, 0),
      event('blake-join', 'Blake', 'join', null, 1),
      event('alex-leave', 'Alex', 'leave', 1_801_000, 2),
      event('blake-leave', 'Blake', 'leave', null, 3),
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

  it('produces the same result for every input-array permutation', () => {
    const events = [
      event('alex-join', 'Alex', 'join', 1_000, 0),
      event('blake-join', 'Blake', 'join', 2_000, 1),
      event('alex-leave', 'Alex', 'leave', 1_801_000, 2),
      event('blake-leave', 'Blake', 'leave', 1_802_000, 3),
    ]

    const allPermutations = permutations(events)

    expect(allPermutations).toHaveLength(24)

    for (const [index, permutation] of allPermutations.entries()) {
      const result = reconstructPlayerSessions(
        `permutation-${index}`,
        permutation,
      )

      expect(result.matchedSessions).toBe(2)
      expect(result.unmatchedJoins).toBe(0)
      expect(result.unmatchedLeaves).toBe(0)

      expect(
        result.sessions.find((session) => session.playerName === 'Alex')
          ?.durationMs,
      ).toBe(1_800_000)

      expect(
        result.sessions.find((session) => session.playerName === 'Blake')
          ?.durationMs,
      ).toBe(1_800_000)
    }
  })

  it('keeps player ordering independent of other players events', () => {
    const result = reconstructPlayerSessions('test', [
      event('alex-join', 'Alex', 'join', 1_000, 0),
      event('blake-leave', 'Blake', 'leave', 2_000, 1),
      event('blake-join', 'Blake', 'join', 3_000, 2),
      event('alex-leave', 'Alex', 'leave', 4_000, 3),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.unmatchedLeaves).toBe(1)
    expect(result.openSessions).toBe(1)
    expect(result.sessions[0]?.playerName).toBe('Alex')
    expect(result.sessions[0]?.durationMs).toBe(3_000)
  })
})

describe('timestamps and session durations', () => {
  it('calculates a zero-duration session when both timestamps are equal', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
      event('leave', 'Alex', 'leave', 1_000, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.durationMs).toBe(0)
  })

  it('keeps a matched session when both timestamps are missing', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', null, 0),
      event('leave', 'Alex', 'leave', null, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBeNull()
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('keeps a matched session when only one timestamp is missing', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
      event('leave', 'Alex', 'leave', null, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBeNull()
  })

  it('calculates duration when both timestamps are estimated', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0, true),
      event('leave', 'Alex', 'leave', 61_000, 1, true),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.durationMs).toBe(60_000)
  })

  it('calculates duration when both timestamps are explicit', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0, false),
      event('leave', 'Alex', 'leave', 61_000, 1, false),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.durationMs).toBe(60_000)
  })

  it('keeps a mixed estimated and explicit pair matched without inventing duration', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0, true),
      event('leave', 'Alex', 'leave', 61_000, 1, false),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBeNull()
    expect(result.invalidDurationSessions).toBe(0)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('does not calculate a negative duration when timestamps are reversed', () => {
    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 2_000, 0),
      event('leave', 'Alex', 'leave', 1_000, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBeNull()
    expect(result.invalidDurationSessions).toBe(1)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
  })

  it('preserves a session longer than 24 hours', () => {
    const duration = 4 * 24 * 60 * 60 * 1000

    const result = reconstructPlayerSessions('test', [
      event('join', 'Alex', 'join', 1_000, 0),
      event('leave', 'Alex', 'leave', 1_000 + duration, 1),
    ])

    expect(result.matchedSessions).toBe(1)
    expect(result.sessions[0]?.status).toBe('complete')
    expect(result.sessions[0]?.durationMs).toBe(duration)
    expect(result.unmatchedJoins).toBe(0)
    expect(result.unmatchedLeaves).toBe(0)
    expect(result.openSessions).toBe(0)
  })

  it('preserves multiple long sessions for the same player', () => {
    const firstDuration = 30 * 60 * 60 * 1000
    const secondDuration = 48 * 60 * 60 * 1000

    const result = reconstructPlayerSessions('test', [
      event('join-1', 'Alex', 'join', 1_000, 0),
      event('leave-1', 'Alex', 'leave', 1_000 + firstDuration, 1),
      event(
        'join-2',
        'Alex',
        'join',
        1_000 + firstDuration + 1_000,
        2,
      ),
      event(
        'leave-2',
        'Alex',
        'leave',
        1_000 + firstDuration + 1_000 + secondDuration,
        3,
      ),
    ])

    expect(result.matchedSessions).toBe(2)
    expect(result.sessions.map((session) => session.durationMs)).toEqual([
      firstDuration,
      secondDuration,
    ])
  })
})
