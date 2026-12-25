import { createRouter, createWebHistory } from 'vue-router'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'story-viewer',
      component: () => import('../views/StoryViewerView.vue'),
    },
  ],
})

export default router
