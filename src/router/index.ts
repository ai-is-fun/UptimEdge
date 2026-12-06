import { createRouter, createWebHistory } from 'vue-router'
import StatusPageView from '@/views/StatusPageView.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: StatusPageView },
    { path: '/status/:slug', name: 'status-page', component: StatusPageView },
    {
      path: '/incidents',
      name: 'incidents',
      component: () => import('@/views/IncidentsView.vue'),
    },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
