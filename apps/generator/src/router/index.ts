import { createRouter, createWebHistory } from 'vue-router'

import { useGeneratorImportStore } from '../stores/generator-import'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: () => import('../views/FolderSelectionView.vue'),
    },
    {
      path: '/progress',
      name: 'progress',
      component: () => import('../views/ImportProgressView.vue'),
    },
    {
      path: '/matching',
      name: 'matching',
      component: () => import('../views/PlayerMatchingView.vue'),
    },
    {
      path: '/results',
      name: 'results',
      component: () => import('../views/GeneratedStoriesView.vue'),
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: { name: 'home' },
    },
  ],
})

router.beforeEach((to) => {
  const store = useGeneratorImportStore()

  if (to.name === 'progress' && !store.workflowActive) {
    return { name: 'home' }
  }

  if (
    to.name === 'matching' &&
    (!store.pendingMatch || store.pendingMatch.unmatchedPlayers.length === 0)
  ) {
    return store.progressPercent === 100 ? { name: 'results' } : { name: 'progress' }
  }

  if (
    to.name === 'results' &&
    (
      !store.importResult ||
      store.importing ||
      store.matchingPlayers ||
      store.progressPercent < 100
    )
  ) {
    return store.workflowActive ? { name: 'progress' } : { name: 'home' }
  }
})

export default router
