'use client'
import { useState } from 'react'
import { motion } from 'motion/react'
import { supabase } from '@/lib/supabase'
import { fade, spring } from '@/lib/motion'
import styles from './SignIn.module.css'

type State = 'idle' | 'sending' | 'sent' | 'error'

/** Sign-in card (06 §1): modal pattern without an image. Not designed in the mock. */
export function SignIn() {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<State>('idle')

  async function send(e: React.FormEvent) {
    e.preventDefault()
    if (!email.trim() || state === 'sending') return
    setState('sending')
    const { error } = await supabase().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${location.origin}/imagepipe/`, shouldCreateUser: false },
    })
    // Same message whether or not the address is the owner's, so it reveals nothing.
    setState(error && error.status !== 400 && error.status !== 422 ? 'error' : 'sent')
  }

  return (
    <main className={styles.page}>
      <motion.form
        className={`${styles.card} glass`}
        onSubmit={send}
        initial={{ scale: 0.88, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ scale: spring.defaultSpatial, opacity: fade(200) }}
        aria-labelledby="signin-title"
      >
        <h1 id="signin-title" className={styles.title}>Sign in</h1>
        {state === 'sent' ? (
          <p className={styles.body} role="status">If that address may sign in, a link is on its way. Open it on this device.</p>
        ) : (
          <>
            <label className="sr-only" htmlFor="email">Email</label>
            <input
              id="email"
              className={styles.field}
              type="email"
              autoComplete="email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
            {state === 'error' && <p className={styles.body} role="alert">Couldn&rsquo;t send the link. Try again.</p>}
            <button className={styles.primary} type="submit" disabled={state === 'sending'}>
              Send link
            </button>
          </>
        )}
      </motion.form>
    </main>
  )
}
