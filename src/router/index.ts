import { createRouter, createWebHistory, type RouteLocationGeneric } from 'vue-router'

function resolveLegacyAdminRedirect(to: RouteLocationGeneric) {
  const rawTab = typeof to.query.tab === 'string' ? to.query.tab : ''
  const tab = rawTab === 'statusPages' ? 'status-pages' : rawTab
  const monitorId = typeof to.query.monitor === 'string' ? to.query.monitor.trim() : ''

  if (tab === 'status-pages') return { name: 'admin-status-pages', replace: true }
  if (tab === 'notifications') return { name: 'admin-notifications', replace: true }
  if (tab === 'maintenances') return { name: 'admin-maintenances', replace: true }
  if (tab === 'settings') return { name: 'admin-settings', replace: true }
  if (monitorId) {
    return { name: 'admin-monitor-detail', params: { id: monitorId }, replace: true }
  }
  return { name: 'admin-monitors', replace: true }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      name: 'home',
      beforeEnter: (to) => {
        if (to.hash && to.hash.length > 1) {
          return { path: '/s', hash: to.hash, replace: true }
        }
      },
      component: () => import('@/views/LandingPageView.vue'),
    },
    {
      path: '/s',
      name: 'status-default',
      component: () => import('@/views/StatusPageView.vue'),
    },
    {
      path: '/s/incidents',
      name: 'status-default-incidents',
      component: () => import('@/views/IncidentsView.vue'),
    },
    {
      path: '/s/:slug',
      name: 'status-short',
      component: () => import('@/views/StatusPageView.vue'),
    },
    {
      path: '/status/:slug',
      name: 'status-page',
      component: () => import('@/views/StatusPageView.vue'),
    },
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
      component: () => import('@/views/AdminView.vue'),
      children: [
        {
          path: '',
          name: 'admin',
          redirect: resolveLegacyAdminRedirect,
        },
        {
          path: 'monitors',
          name: 'admin-monitors',
          component: () => import('@/views/admin/MonitorsView.vue'),
        },
        {
          path: 'monitors/:id',
          name: 'admin-monitor-detail',
          component: () => import('@/views/admin/MonitorsView.vue'),
        },
        {
          path: 'status-pages',
          name: 'admin-status-pages',
          component: () => import('@/views/admin/StatusPagesView.vue'),
        },
        {
          path: 'notifications',
          name: 'admin-notifications',
          component: () => import('@/views/admin/NotificationsView.vue'),
        },
        {
          path: 'maintenances',
          name: 'admin-maintenances',
          component: () => import('@/views/admin/MaintenancesView.vue'),
        },
        {
          path: 'settings',
          name: 'admin-settings',
          component: () => import('@/views/admin/SettingsView.vue'),
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
