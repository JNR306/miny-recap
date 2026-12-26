import type { StorySlideDefinition } from '../types'

export const advancementsStory: StorySlideDefinition = {
  type: 'advancements',

  requiredFields: [
    'advancements[].completed',
  ],

  async resolve(context) {
    const records = await context.getAdvancements()

    const advancements = records.filter(
      (record) => record.kind === 'advancement',
    )

    if (advancements.length === 0) {
      return {
        status: 'incomplete',
        type: 'advancements',
        requiredFields: [...this.requiredFields],
        missingFields: [...this.requiredFields],
        reason: 'No advancement records were found for this player.',
      }
    }

    const completed = advancements.filter(
      (record) => record.completed,
    ).length

    return {
      status: 'complete',
      slide: {
        type: 'advancements',
        completed,
      },
    }
  },
}
