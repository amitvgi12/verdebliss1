'use client'
import { create } from 'zustand'
import { supabase } from '@/lib/supabase'
import {
  AUTH_LINK_FAILED_MESSAGE,
  AUTH_RETURN_PATH,
  takeRecoveryLink,
  takeUnusedAuthLink,
} from '@/lib/auth-link'
import { clearGuestCheckoutDraft } from '@/lib/checkout-draft'
import { useWishlistStore } from '@/store/wishlistStore'
import type { AuthState } from '@/types'

const AUTH_INIT_TIMEOUT_MS = 8000
let authListenerAttached = false
let authLinkFailed = false

/** Personal data of the signed-in customer that lives outside this store. */
function clearCustomerData() {
  useWishlistStore.getState().clear()
  clearGuestCheckoutDraft()
}

/** Deletes the session that supabase-js keeps under `sb-<project>-auth-token`. */
function removeStoredSession() {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (/^sb-.+-auth-token/.test(key)) window.localStorage.removeItem(key)
    }
  } catch {
    // Storage can be blocked by the browser; then no session was stored either.
  }
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  profile: null,
  loading: true,
  initializationError: null,
  recoveryMode: false,

  init: async () => {
    set({ loading: true, initializationError: null })

    if (!authListenerAttached) {
      supabase.auth.onAuthStateChange((event, session) => {
        if (event === 'PASSWORD_RECOVERY') {
          set({ recoveryMode: true })
        }

        const previousUserId = get().user?.id
        const userChanged = previousUserId !== undefined && previousUserId !== session?.user?.id
        // Also runs for a sign-out or account switch made in another tab.
        if (userChanged) clearCustomerData()

        if (session?.user) {
          set({
            user: session.user,
            loading: false,
            initializationError: null,
            ...(userChanged ? { profile: null } : {}),
          })
          setTimeout(() => {
            void get().fetchProfile(session.user.id)
          }, 0)
        } else {
          set({ user: null, profile: null, loading: false, recoveryMode: false })
        }
      })
      authListenerAttached = true
    }

    try {
      const {
        data: { session },
        error,
      } = await withTimeout(supabase.auth.getSession(), AUTH_INIT_TIMEOUT_MS)

      if (error) throw error
      if (takeUnusedAuthLink()) authLinkFailed = true

      if (session?.user) {
        authLinkFailed = false
        set({
          user: session.user,
          loading: false,
          initializationError: null,
          ...(takeRecoveryLink() ? { recoveryMode: true } : {}),
        })
        void get().fetchProfile(session.user.id)
      } else {
        set({
          user: null,
          profile: null,
          loading: false,
          initializationError: authLinkFailed ? AUTH_LINK_FAILED_MESSAGE : null,
        })
      }
    } catch (error) {
      set({
        user: null,
        profile: null,
        loading: false,
        initializationError: formatInitializationError(error),
      })
    }
  },

  fetchProfile: async (userId) => {
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).single()
    // The reply can arrive after a sign-out or an account switch.
    if (data && get().user?.id === userId) set({ profile: data })
  },

  // Supabase ignores captchaToken until CAPTCHA protection is on in its dashboard.
  signIn: async (email, password, captchaToken) => {
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken },
    })
    if (error) throw error
    return data
  },

  signUp: async (email, password, fullName, skinType, captchaToken) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, skin_type: skinType },
        emailRedirectTo: `${window.location.origin}${AUTH_RETURN_PATH}`,
        captchaToken,
      },
    })
    if (error) throw error
    return data
  },

  resetPassword: async (email, captchaToken) => {
    const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}${AUTH_RETURN_PATH}`,
      captchaToken,
    })
    if (error) throw error
    return data
  },

  updatePassword: async (password) => {
    const { data, error } = await supabase.auth.updateUser({ password })
    if (error) throw error
    set({ recoveryMode: false })
    return data
  },

  clearRecoveryMode: () => set({ recoveryMode: false }),

  signInWithGoogle: async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}${AUTH_RETURN_PATH}` },
    })
    if (error) throw error
  },

  signOut: async () => {
    // When the server call fails (offline, 5xx), supabase-js returns an error and
    // keeps the session in the browser, for every scope. Remove it here, so the
    // page never says "signed out" while the next visitor is still signed in.
    const failed = await supabase.auth.signOut().then(
      (result) => Boolean(result?.error),
      () => true
    )
    if (failed) removeStoredSession()
    if (get().user) clearCustomerData()
    set({ user: null, profile: null, recoveryMode: false })
  },

  refreshProfile: async () => {
    const userId = get().user?.id
    if (userId) await get().fetchProfile(userId)
  },
}))

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('auth-bootstrap-timeout')), timeoutMs)
  })

  try {
    return await Promise.race([promise, timeout])
  } finally {
    if (timeoutId) clearTimeout(timeoutId)
  }
}

function formatInitializationError(error: unknown) {
  if (error instanceof Error && error.message === 'auth-bootstrap-timeout') {
    return 'Account services are taking longer than expected. You can still sign in below.'
  }
  return 'We could not verify your account session. You can still sign in below.'
}
