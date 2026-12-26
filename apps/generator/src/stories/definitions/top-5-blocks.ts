import type { StorySlideDefinition } from '../types'

function isMinedBlocksCategory(category: string): boolean {
  const normalized = category.toLowerCase()

  return normalized === 'mined' || normalized.endsWith(':mined')
}

export const top5BlocksStory: StorySlideDefinition = {
  type: 'top-5-blocks',

  requiredFields: [
    'statistics.mined[].statistic',
    'statistics.mined[].value',
  ],

  async resolve(context) {
    const statistics = await context.getStatistics()

    const blocks = statistics
      .filter(
        (entry) =>
          isMinedBlocksCategory(entry.category) &&
          entry.value > 0,
      )
      .sort(
        (a, b) =>
          b.value - a.value ||
          a.statistic.localeCompare(b.statistic),
      )
      .slice(0, 5)
      .map((entry) => ({
        name: entry.statistic,
        count: entry.value,
      }))

    if (blocks.length === 0) {
      return {
        status: 'incomplete',
        type: 'top-5-blocks',
        requiredFields: [...this.requiredFields],
        missingFields: [...this.requiredFields],
        reason: 'No mined blocks with a positive count were found.',
      }
    }

    return {
      status: 'complete',
      slide: {
        type: 'top-5-blocks',
        blocks,
      },
    }
  },
}
