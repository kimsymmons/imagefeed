'use client'
import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { authEnabled, supabase } from '@/lib/supabase'
import { SignIn } from './SignIn'

/** Owner-only access (06 §1). With Supabase unset (local mock), the gate is open. */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(authEnabled ? undefined : null)

  useEffect(() => {
    if (!authEnabled) return
    const sb = supabase()
    sb.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  if (!authEnabled) {
    // Only the mock may run without sign-in. Real data always needs Supabase.
    if (process.env.NEXT_PUBLIC_IMAGEPIPE_SOURCE && process.env.NEXT_PUBLIC_IMAGEPIPE_SOURCE !== 'mock') {
      return <p style={{ padding: 96, textAlign: 'center', color: 'var(--text-3)' }}>Sign-in is not set up yet.</p>
    }
    return <>{children}</>
  }
  if (session === undefined) return null // the ground only, while the session is read
  if (!session) return <SignIn />
  return <>{children}</>
}
