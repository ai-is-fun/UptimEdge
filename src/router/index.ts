import { createRouter, createWebHistory } from 'vue-router'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/s/:slug', name: 'status-short', component: () => import('@/views/StatusPageView.vue') },
    { path: '/status/:slug', name: 'status-page', component: () => import('@/views/StatusPageView.vue') },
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
