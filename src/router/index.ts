import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import StatusPageView from '@/views/StatusPageView.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/s/:slug', name: 'status-short', component: StatusPageView },
    { path: '/status/:slug', name: 'status-page', component: StatusPageView },
    {
      path: '/s/:slug/incidents',
      name: 'status-incidents',
      component: () => import('@/views/IncidentsView.vue'),
    },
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
