# imagefeed

Private viewer for the ImagePipe library: screenshots and photos that n8n ingests, classifies, tags and stores in Supabase. Served at `kimsymmons.garden/imagepipe/` from Vercel.

The build spec (seven .md files in the Claude project) is the source of truth. Work is planned in Linear, project **ImagePipe**, one milestone per slice.

## Run it

```sh
npm install
cp .env.example .env.local   # mock data by default; no keys needed
npm run dev                  # http://localhost:3000/imagepipe/
```

## Data sources

All data goes through one module, `lib/api`. Pick the back end with `NEXT_PUBLIC_IMAGEPIPE_SOURCE`:

| Value | Reads from | Use |
| --- | --- | --- |
| `mock` | Generated fake library (520 images) | Local work, demos |
| `supabase` | Supabase tables and storage directly, read-only (handover §6) | Slices 0–1, until the n8n API exists |
| `api` | n8n webhooks (handover §5) | From slice 2 on |

Search and delete need the n8n API in every mode.

## Sign-in

When `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` are set, the site requires a Supabase magic link (owner only, sign-ups off). Without them the gate is open, for local mock work.

Only the anon key belongs in the browser. Never put the service-role, OpenAI or Anthropic keys in this project or in Vercel's public env vars.

## Slices

| Slice | State |
| --- | --- |
| 0 Shell and sign-in | Built |
| 1 Feed and detail | Built |
| 2 Search | Waits for n8n `GET /search` |
| 3 Filters | Waits for n8n `GET /images`, `GET /vocabulary` |
| 4 Sort | Not started |
| 5 Delete | Waits for n8n `DELETE /images/:id` |

## Motion

Material 3 Expressive springs, verified against androidx `ExpressiveMotionTokens.kt` (`lib/motion.ts`). JS springs (Motion) drive the image expand and entrances; CSS `linear()` easings generated from the same springs drive hover and the search pill (`app/globals.css`).
