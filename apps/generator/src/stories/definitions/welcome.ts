import type { StorySlideDefinition } from '../types'

const WELCOME_QUOTES = [
  'Your pickaxe has seen things.',
  'You definitely said “just one more minute”.',
  'Some people touch grass. You removed it one block at a time.',
  'The world did not build itself. And apparently, neither did you stop.',
] as const

function hashString(value: string): number {
  let hash = 0x811c9dc5

  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }

  return hash >>> 0
}

function selectQuote(uuid: string): string {
  const index = hashString(uuid.toLowerCase()) % WELCOME_QUOTES.length
  return WELCOME_QUOTES[index]!
}

export const welcomeStory: StorySlideDefinition = {
  type: 'welcome',

  requiredFields: [
    'player.uuid',
    'player.name',
  ],

  async resolve({ player }) {
    const missingFields: string[] = []

    if (!player.uuid.trim()) {
      missingFields.push('player.uuid')
    }

    if (!player.name?.trim()) {
      missingFields.push('player.name')
    }

    if (missingFields.length > 0) {
      return {
        status: 'incomplete',
        type: 'welcome',
        requiredFields: [...this.requiredFields],
        missingFields,
        reason: 'The player identity is incomplete.',
      }
    }

    return {
      status: 'complete',
      slide: {
        type: 'welcome',
        quote: selectQuote(player.uuid),
      },
    }
  },
}
