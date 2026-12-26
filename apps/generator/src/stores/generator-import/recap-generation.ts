import { ref, type Ref } from 'vue'
import {
  createPlayerStoryUrl,
  encodePlayerStory,
} from '../../../../../packages/encoding/src'
import { getImportPageDataByType, deleteLocalImportData } from '../../importer'
import {
  generatePlayerStory,
  type StoryPlayerIdentity,
} from '../../stories'
import type { RecapLink } from './types'

interface ProgressState {
  progressHeading: Ref<string>
  progressMessage: Ref<string>
  progressPercent: Ref<number>
}

export function createRecapGeneration(progress: ProgressState) {
  const recapLinks = ref<RecapLink[]>([])
  const recapLinkNotice = ref('')
  const copiedRecapKey = ref<string | null>(null)
  const recapLinksGenerated = ref(false)

  function reset() {
    recapLinks.value = []
    recapLinkNotice.value = ''
    copiedRecapKey.value = null
    recapLinksGenerated.value = false
  }

  function getViewerBaseUrl(): string {
    const configuredUrl = import.meta.env.VITE_RECAP_VIEWER_URL
    if (configuredUrl?.trim()) {
      return new URL(configuredUrl, window.location.origin).toString()
    }

    if (import.meta.env.DEV) {
      return new URL(`${window.location.protocol}//${window.location.hostname}:5174/`).toString()
    }

    const viewerPath = import.meta.env.BASE_URL.replace(/generator\/?$/, '')
    return new URL(viewerPath || '/', window.location.origin).toString()
  }

  function completionMessage(): string {
    return recapLinks.value.length === 0
      ? 'No complete player stories were found. Temporary import data was removed.'
      : `Created ${recapLinks.value.length.toLocaleString()} player stories. Temporary import data was removed.`
  }

  async function removeTemporaryImportData(importId: string) {
    progress.progressPercent.value = 98
    progress.progressMessage.value = 'Removing imported statistics, logs and intermediate data...'
    await deleteLocalImportData(importId)
    progress.progressPercent.value = 100
    progress.progressMessage.value = completionMessage()
  }

  async function generate(importId: string) {
    progress.progressHeading.value = 'Creating player stories'
    progress.progressMessage.value = 'Preparing story slides...'
    progress.progressPercent.value = Math.max(progress.progressPercent.value, 90)
    reset()

    const overviewPages = await getImportPageDataByType(importId, 'player-overview')
    const matchedPlayers = overviewPages.filter(
      (page) => page.pageType === 'player-overview' && page.playerUuid !== null,
    )

    if (matchedPlayers.length === 0) {
      recapLinkNotice.value =
        'No UUID-backed player identities were found. Log-only identities cannot be matched reliably to statistics and advancements.'
      recapLinksGenerated.value = true
      await removeTemporaryImportData(importId)
      return
    }

    const viewerBaseUrl = getViewerBaseUrl()
    const generated: RecapLink[] = []
    let incompleteSlides = 0
    let playersWithoutSlides = 0

    for (const [index, page] of matchedPlayers.entries()) {
      if (page.pageType !== 'player-overview' || page.playerUuid === null) continue
      const player: StoryPlayerIdentity = {
        playerKey: page.playerKey,
        uuid: page.playerUuid,
        name: page.playerName,
      }

      progress.progressMessage.value = `Creating story for ${player.name || player.uuid}...`
      const story = await generatePlayerStory(importId, player)
      incompleteSlides += story.incompleteSlides.length

      if (story.payload.slides.length > 0) {
        const encoded = await encodePlayerStory(story.payload)
        generated.push({
          playerKey: player.playerKey,
          name: player.name || player.uuid,
          uuid: player.uuid,
          url: createPlayerStoryUrl(encoded, viewerBaseUrl),
          payloadSizeBytes: new TextEncoder().encode(encoded).length,
        })
      } else {
        playersWithoutSlides += 1
      }

      progress.progressPercent.value = 90 + Math.round(((index + 1) / matchedPlayers.length) * 7)
    }

    recapLinks.value = generated.sort((a, b) => a.name.localeCompare(b.name))
    const notices: string[] = []
    if (incompleteSlides > 0) {
      notices.push(`${incompleteSlides} incomplete slides were skipped because required player data was unavailable.`)
    }
    if (playersWithoutSlides > 0) {
      notices.push(`${playersWithoutSlides} players had no complete slides and were excluded from the generated stories.`)
    }
    recapLinkNotice.value = notices.join(' ')

    // Set this before cleanup so retrying after a deletion error does not
    // regenerate stories whose links are already available.
    recapLinksGenerated.value = true
    await removeTemporaryImportData(importId)
  }

  async function copy(recap: RecapLink) {
    try {
      await navigator.clipboard.writeText(recap.url)
      copiedRecapKey.value = recap.playerKey
    } catch {
      recapLinkNotice.value =
        'The link could not be copied automatically. Open the story and copy its address from the browser.'
    }
  }

  return {
    recapLinks,
    recapLinkNotice,
    copiedRecapKey,
    recapLinksGenerated,
    reset,
    generate,
    removeTemporaryImportData,
    copy,
  }
}
