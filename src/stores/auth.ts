import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, fetchAdminStatus, loginAdmin, logoutAdmin, setUnauthorizedHandler } from '@/api'
import { useDashboardStore } from './dashboard'
import { useMonitorsStore } from './monitors'
import { useWebDavStore } from './webdav'

export type LoginErrorCode = '' | 'invalid_password' | 'not_configured' | 'unknown'

export const useAuthStore = defineStore('auth', () => {
  const checking = ref(true)
  const configured = ref(false)
  const authenticated = ref(false)
  const loggingIn = ref(false)
  const loginError = ref('')
  const loginErrorCode = ref<LoginErrorCode>('')

  function markUnauthenticated() {
    authenticated.value = false
    useMonitorsStore().reset()
    useDashboardStore().reset()
    useWebDavStore().reset()
  }

  setUnauthorizedHandler(() => {
    markUnauthenticated()
  })

  async function checkStatus(initialMonitorId?: string | null): Promise<boolean> {
    checking.value = true
    try {
      const data = await fetchAdminStatus()
      configured.value = Boolean(data.configured)
      if (data.authenticated) {
        const ok = await useDashboardStore().loadDashboard({ initialMonitorId })
        authenticated.value = ok
        return ok
      }
      authenticated.value = false
      return false
    } catch {
      authenticated.value = false
      return false
    } finally {
      checking.value = false
    }
  }

  async function login(password: string): Promise<boolean> {
    if (!password) return false
    loggingIn.value = true
    loginError.value = ''
    loginErrorCode.value = ''
    try {
      await loginAdmin(password)
      authenticated.value = true
      const loaded = await useDashboardStore().loadDashboard()
      if (!loaded) {
        authenticated.value = false
        return false
      }
      return true
    } catch (err: unknown) {
      authenticated.value = false
      if (err instanceof ApiError) {
        if (err.status === 401) {
          loginErrorCode.value = 'invalid_password'
        } else if (err.status === 503) {
          loginErrorCode.value = 'not_configured'
        } else {
          loginErrorCode.value = 'unknown'
          loginError.value = err.message
        }
      } else {
        loginErrorCode.value = 'unknown'
        loginError.value = err instanceof Error ? err.message : ''
      }
      return false
    } finally {
      loggingIn.value = false
    }
  }

  async function logout() {
    try {
      await logoutAdmin()
    } catch {
      // Ignore network failures on logout; local session state still clears
    }
    markUnauthenticated()
  }

  return {
    checking,
    configured,
    authenticated,
    loggingIn,
    loginError,
    loginErrorCode,
    markUnauthenticated,
    checkStatus,
    login,
    logout,
  }
})
