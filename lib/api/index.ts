// The one API client module. Switch source with NEXT_PUBLIC_IMAGEPIPE_SOURCE.
import { mockApi } from './mock'
import { n8nApi } from './n8n'
import { supabaseApi } from './supabase-direct'
import type { ImageApi } from './types'

const source = process.env.NEXT_PUBLIC_IMAGEPIPE_SOURCE ?? 'mock'

export const api: ImageApi = source === 'api' ? n8nApi : source === 'supabase' ? supabaseApi : mockApi
export * from './types'
