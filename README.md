# Dhindhora (ढिंढोरा)

**Beat the town drum for your shop.** Dhindhora is a free, in-browser studio that turns a short chit, written in
Hindi, English or Hinglish, into a hand-painted, silent motion promo for WhatsApp Status, Instagram Reels and YouTube
Shorts. A sweet shop, a kirana, a tuition centre: fill in a name, one line of news and three good things, press
**Banao**, and the drummer beats his dhol while the scenes paint themselves.

Live: https://dhindhora.vercel.app

The whole app is a lane in an Indian bazaar at dusk. Your shops are shopfronts with steel shutters you pull up.
The brief is a parchi on a wooden plank, the storyboard is a plaster wall of posters, the editor is a tent with a
projector, and the export is a green cast-iron hand press whose wheel turns with the real encode progress.

## Features

- **Parchi (brief):** shop name, one line, 3 to 6 points, up to 4 numbers (tagged "sample" until they are real),
  an offer (old price, new price, end date), brand colours as tin lids, a logo, and up to 3 product photos.
  A "fill an example" button shows the whole thing working before you type a word.
- **Director, not AI:** a pure, deterministic function picks the scenes from the brief (a rolling shutter, a taxi
  meter for numbers, kites for three points, a price slash, a countdown, a product photo in a painted frame with a
  slow Ken Burns move and a price stamp, a lit hoarding end card with a WhatsApp QR). "Phir se phento" deals a new take.
- **Five painted looks:** Truck Art, Cinema Poster, Kirana Board, Akhbaar, Neon Chowk, each with its own fonts,
  texture, border and transition. Swipe the preview to change the look.
- **Deewar (wall):** every scene as a poster. Tap to edit its lines, hold and drag to reorder.
- **Tambu (booth):** a one-screen editor. Tap words on the video to retype them in place (with Hinglish to Devanagari),
  trim, split, duplicate and reorder scenes on the reel strip, loop, slow motion, an inspector, and a named
  history ledger (Munim ji ki Bahi) with undo and redo.
- **Chhapakhana (press):** a frame-exact MP4 (or WebM) made in the browser with WebCodecs, faster than real time,
  silent and without a watermark, in Status, Reel, Square and Wide presets.
- **Share link:** a link plays the video live from about 10 KB of data, with big Call, WhatsApp and map buttons for
  the customer who opens it. Unlisted by default; members can publish to a public gallery that others can remix.
- **Safety:** reports go to a review desk at `/admin/reports`. A shop's unlisted link is never taken down by
  strangers' reports alone; a public video is hidden early only when three different networks report it. The owner
  sees "Link review mein hai" in the press and can ask for another look.
- **Works on patchy 4G:** every edit is kept on the device first (IndexedDB) and synced with optimistic concurrency
  and a three-way merge. A service worker keeps the studio opening offline.
- **Accounts are optional:** you start as a guest; signing up with email and password moves your shops into the account.
- **Calm mode** and `prefers-reduced-motion` are honoured everywhere; every control is at least 44 px.

## Stack

- Next.js 16 (App Router) with React 19, TypeScript, Tailwind CSS 4 and Motion for the UI
- A zero-dependency canvas renderer (`packages/renderer`) shared by the studio, the exporter and the share page
- A vanilla share-page player built to plain ES modules under `public/r/<version>/` at build time
- Mediabunny for MP4/WebM muxing, WebCodecs for encoding, MediaRecorder as the fallback
- Neon serverless Postgres for projects, revisions, logos and photos (64 KB WebP each), reports and rate limits
- zod for every request body, scrypt-hashed passwords, httpOnly session cookies, a strict CSP with nonces
- Vercel (Hobby) for hosting and the daily clean-up cron

## Free setup

Everything runs on free tiers: Vercel Hobby, Neon Free (0.5 GB) and GitHub. No card is needed anywhere.

1. Create a free Neon project and copy its connection string.
2. Fork this repo and import it into Vercel (Hobby). Vercel installs and builds it; the build first runs
   `node scripts/build-player.mjs`, then `next build`.
3. Set these environment variables in Vercel (and in `.env.local` for local work):

   | Name | What it is |
   | --- | --- |
   | `DATABASE_URL` | The Neon connection string |
   | `AUTH_SECRET` | A long random string that signs cookies |
   | `IP_HASH_SALT` | A long random string; IPs are only ever stored hashed with it |
   | `CRON_SECRET` | A long random string; Vercel Cron sends it to `/api/cron/sweep` |
   | `ADMIN_TOKEN` | Optional. A key of 16+ characters that opens the review desk at `/admin/reports` |
   | `ADMIN_EMAILS` | Optional. Comma-separated member emails that open the review desk after signing in |

4. Create the tables: `node --env-file=.env.local scripts/migrate.mjs` (applies `db/migrations/*.sql` once each).
5. Optionally seed the three demo shops: `node scripts/build-player.mjs && node --env-file=.env.local scripts/seed-demos.mjs`.

The daily cron deletes shops closed more than 30 days ago, logos and photos nothing points at, idle guests and old
rate-limit rows, and logs a warning when the database passes 350 MB of the free 512 MB.

Fonts are bundled under `public/f/` (SIL Open Font License, see `public/f/OFL.txt`).

Made by Rutvi Rupani.
