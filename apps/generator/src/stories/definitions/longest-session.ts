import type { StorySlideDefinition } from '../types'

function getSessionDuration(
  session: {
    joinedAt: number | null
    leftAt: number | null
    durationMs: number | null
  },
): number | null {
  const duration =
    session.durationMs ??
    (
      session.joinedAt !== null && session.leftAt !== null
        ? session.leftAt - session.joinedAt
        : null
    )

  if (
    duration === null ||
    !Number.isFinite(duration) ||
    duration < 0
  ) {
    return null
  }

  return duration
}

export const longestSessionStory: StorySlideDefinition = {
  type: 'longest-session',

  requiredFields: [
    'sessions[].durationMs',
    'sessions[].joinedAt',
  ],

  async resolve(context) {
    const sessions = await context.getSessions()

    let longestSession: {
      durationMs: number
      joinedAt: number
    } | null = null

    for (const session of sessions) {
      if (session.status !== 'complete') continue

      const durationMs = getSessionDuration(session)
      const joinedAt = session.joinedAt

      if (
        durationMs === null ||
        joinedAt === null ||
        !Number.isFinite(joinedAt)
      ) {
        continue
      }

      if (
        !longestSession ||
        durationMs > longestSession.durationMs
      ) {
        longestSession = {
          durationMs,
          joinedAt,
        }
      }
    }

    if (!longestSession) {
      return {
        status: 'incomplete',
        type: 'longest-session',
        requiredFields: [...this.requiredFields],
        missingFields: [...this.requiredFields],
        reason: 'No complete session with a valid duration and start date was found.',
      }
    }

    return {
      status: 'complete',
      slide: {
        type: 'longest-session',
        durationMs: longestSession.durationMs,
        joinedAt: longestSession.joinedAt,
      },
    }
  },
}
