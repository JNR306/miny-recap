
import {
  resolvePlayerPage,
  type PlayerPageContext,
  type PlayerPageType,
} from '../../../../packages/core/src/page-data'

import {
  createLocalPageDataSource,
} from './local-page-data-source'

export function createLocalPlayerPageResolver() {
  const source = createLocalPageDataSource()

  return {
    resolve<K extends PlayerPageType>(
      pageType: K,
      context: PlayerPageContext,
    ) {
      return resolvePlayerPage(pageType, context, source)
    },
  }
}
