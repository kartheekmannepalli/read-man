# Read Man

A personal morning news app: a short, balanced edition every morning, a reading
list, and a reader. Installable PWA on Firebase. The full product brief is in
[CLAUDE.md](CLAUDE.md).

```
web/        React + Vite + TypeScript PWA
functions/  Cloud Functions v2 (Node 22): scheduled collection, Cloud Tasks, callable API
shared/     Types and pure helpers used by both (imported via the @shared alias)
seed/       outlets.json: outlet bias ratings, paywall type and feeds
scripts/    configure.mjs: lock the app to your account
```

## First-time setup (on your machine)

Prereqs: Node 22, `npm i -g firebase-tools`, `firebase login`.
The Firebase project is `read-man` (already in `.firebaserc`).

```sh
npm run install:all          # installs functions/ and web/
npm --prefix web run build
firebase deploy --only hosting
```

Then lock the app to your account and deploy the rest:

1. Open https://read-man.web.app and sign in with Google. You'll see
   **"This app is private"** with your user ID. Copy it.
2. Run:
   ```sh
   npm run configure -- --owner <your-user-id>
   npm run deploy               # rules, functions, hosting
   ```
3. Reload the app. You'll go through onboarding, then tap
   **Build today's edition** to get your first edition right away.

`configure` writes your UID into `firestore.rules`, `storage.rules` and
`functions/.env`. Until it runs, the rules deny everyone.

### One-time console settings

- **Cloud Tasks permissions.** The scheduled job enqueues tasks. If the first
  run logs `PERMISSION_DENIED` on enqueue, grant the default compute service
  account (`<project-number>-compute@developer.gserviceaccount.com`) the
  *Cloud Tasks Enqueuer* and *Service Account User* roles in IAM.
- **Candidate TTL.** `firestore.indexes.json` declares a TTL on
  `candidates/*/items.expireAt` (7 days). `firebase deploy --only firestore`
  applies it; confirm under Firestore > Time-to-live.
- **Authorized domains.** Firebase adds `read-man.web.app` and
  `read-man.firebaseapp.com` automatically. Add any custom domain under
  Authentication > Settings.

## How the morning edition works (week 1)

1. `morningCollect` runs at **05:30 Pacific**. It upserts `seed/outlets.json`
   into `outlets/`, then enqueues one `collectFeed` Cloud Task per RSS feed,
   one for Hacker News and one GDELT query per chosen topic.
2. Each `collectFeed` task fetches and parses its source, keeps items from the
   last 24 hours, normalises URLs (`articleId = sha1(canonical URL)`) and
   writes them to `candidates/{date}/items`.
3. 15 minutes later `buildEdition` ranks the candidates and writes
   `users/{uid}/editions/{date}` plus the picked `articles/{id}`.
4. The **Build today's edition** button calls `buildEditionNow`, which does all
   of that inline (no tasks) for testing or a fresh start.

Ranking (`functions/src/lib/rank.ts`), no LLM yet:

- **Rules:** drop items older than 24h, unknown or hard-paywalled outlets, and
  outrage/filler headlines (`BLOCKED_PATTERNS`); dedupe by canonical URL.
- **Topic:** the section feed's topic, else keyword match on title + dek.
- **Score:** `0.6 × topic match + 0.35 × recency (8h half-life)` plus small
  bonuses for stories several outlets covered and for items with a dek.
- **Caps:** max 2 per outlet, 2 per story cluster, and (with 3+ topics) 2 per
  topic, relaxed if the edition would come up short.
- **Outside your bubble:** the best items from outlets on the other side of
  your leaning (Center readers get one from each side).

Outlet bias ratings in `seed/outlets.json` are a hand-assigned starting point,
not imported from a ratings service. See [seed/README.md](seed/README.md).

## Saving articles (week 2)

- **Save** on a pick writes `users/{uid}/saved/{id}` with `status: "pending"`.
  The paste box (and later the share target and iOS Shortcut) calls
  `POST /api/save {url}` with a Firebase ID token, which does the same.
- `processSavedArticle` (Firestore trigger) picks up anything that becomes
  `pending`: checks robots.txt, fetches the page (browser UA, 10s timeout),
  runs Readability and DOMPurify, stores `articles/{id}/content.html` and up to
  15 images in Cloud Storage, then marks the item `ready`.
- **Paywalls and meters are respected, never bypassed.** Gated text is never stored:
  - Hard-paywall outlets aren't fetched (`paywalled`).
  - JSON-LD `isAccessibleForFree: false`, or a 401/402, becomes `external`: a
    "Read on site" row (title, dek, outlet) that opens the original, where your own
    meter or subscription applies, and can still be marked finished.
  - Under ~800 characters of text from a non-metered outlet is also `external`.
  - A 403/429 is retried once with an honest `ReadMan` user agent; if the site
    still refuses, the item is `blocked` ("open the original") rather than paywalled.
- **Reading "Read on site" items without leaving the app.** Tapping one asks
  `GET /api/frameable?url=` (owner only; reads response headers, stores nothing)
  whether the site allows embedding. If it does, the page opens in a full-screen
  viewer inside Read Man (Close, Mark finished, open in browser). If it doesn't, the
  installed app navigates in place, so Android (TWA/WebAPK), iPhone and desktop open
  it in the app's own browser view with a close button back to Read Man, using your
  own sign-ins and meter; on return the Reading list asks "Done with …?". In a plain
  browser tab it opens a new tab. No native change, so the APK needs no rebuild.
- Metered outlets rank lower in the edition so free-to-read articles fill most picks.
- Failed saves show the reason and a **Retry** button, which just sets the
  status back to `pending`.

## Offline, reader and sharing (week 3)

- **Offline.** The service worker precaches the app shell (and caches the
  Google Fonts). Firestore's persistent cache keeps prefs, editions and the
  saved list. Every `ready` saved article's body and images are copied into
  IndexedDB (`web/src/offline.ts`), so the reader works with no connection.
  Reading-list rows show **Offline** once cached.
- **Reader.** Serif body, A−/A+ text size and a light/dark toggle (both saved
  in prefs), **Mark as finished** (sets `saved.readAt`), link to the original.
  Today cards open the reader once a pick has been saved.
- **Android share target.** Installed PWA appears in the share sheet; it opens
  `/share?url=…`, which saves the link.
- **iPhone Shortcut.** Preferences > *Save from other apps* makes a personal
  token (only its SHA-256 is stored, at `users/{uid}/private/shortcut`) and
  shows the Shortcut steps: *Get Contents of URL*, POST to
  `https://read-man.web.app/api/save`, header `Authorization: Bearer <token>`,
  JSON body `{"url": Shortcut Input}`.
- **Mac bookmarklet.** Drag *+ Read Man* from Preferences to the bookmarks
  bar; it opens a small `/share` window that saves the page and closes.

## Smarts, habit and push (week 4)

**Ranking funnel** (`functions/src/lib/edition.ts`), each stage optional:

1. **Rules** (free): as in week 1.
2. **Embeddings** (free): `all-MiniLM-L6-v2` runs inside the function via
   `@huggingface/transformers`. Each article's title + dek is embedded once
   and stored at `embeddings/{articleId}`. Your interest profile is the mean of
   your topics' seed phrases blended with an exponential moving average of
   articles you save (weight 0.15) and finish (0.25), stored on
   `users/{uid}.interest`. Top 30 by similarity, plus 10 from the other side
   for the challenge pass.
3. **Claude Haiku** (`claude-haiku-5-5`): one call per morning with those
   ~40 headlines, deks, outlets and bias (never article text), returning
   `{id, q: 0-10, why}` as structured output. Final score
   `0.6 × similarity + 0.4 × quality`. Scores are cached at
   `llmScores/{articleId}` and never recomputed.
4. **Budget guard:** tokens and estimated cost per month go to
   `stats/llm/months/{yyyy-mm}`. Above `LLM_MONTHLY_CAP_USD` (default 5, in
   `functions/.env`) the LLM step is skipped. If the key is missing, the call
   fails or the cap is hit, the edition ships with the embedding ranking; if
   embeddings fail, with the week 1 rules.

The key is the `ANTHROPIC_API_KEY` secret
(`firebase functions:secrets:set ANTHROPIC_API_KEY`). The first build after a
cold start downloads the ~25 MB model to `/tmp`, so it is slower.

**Habit.** *Mark read* on a Today card, or *Mark as finished* in the reader,
writes `users/{uid}/reads/{id}`. `recordRead` keeps
`users/{uid}/stats/streak`: a day counts toward the streak once you finish one
article; the daily goal is 3. Today shows both.

**Push.** One-time setup: Firebase console > Project settings > Cloud
Messaging > Web Push certificates > *Generate key pair*, then
`npm run configure -- --vapid <public key>` and redeploy hosting. Turn it on
per device in Preferences (on iPhone, from the Home Screen app).
`deliveryCheck` runs every 15 minutes from 4 to 11 AM Pacific and sends one
notification per edition once your delivery time has passed.

## Regions: US, India, World

Preferences → **Regions** sets how many picks come from each region (default US 2, India 2, World 1; the total is your picks per day).

- Every outlet in `seed/outlets.json` has a home `region`, and some feeds (e.g. NYT World, BBC India) set a feed-level region.
- Each article is classified from its feed, then its title/dek keywords (India first, then US vs. world), then the outlet's home region.
- The edition fills each region's quota first (shared outlet and story caps), then tops up by score if a region runs short.
- Indian outlets are rated on India's own political spectrum, and there's a separate "Indian politics" leaning, so "Outside your bubble" picks the opposite side for each outlet's region.
- 12 Indian outlets are seeded (The Hindu, Indian Express, Hindustan Times, ThePrint, Mint, Scroll.in, The Wire, Newslaundry, NDTV, Times of India, Firstpost, Swarajya), plus GDELT queries limited to India. Their feed URLs and bias ratings are a starting point; edit the JSON and re-run the seed to adjust.

## Reading features

- **Ratings:** 👍 "More like this" / 👎 "Less like this" on Today cards, in the reader and on Reading list rows (`users/{uid}/ratings/{id}`). The `recordRating` trigger nudges the interest profile toward liked articles (weight 0.35, stronger than a save) and builds a separate "disliked" vector that is subtracted from the profile, so tomorrow's embedding ranking reflects them. Tap again to clear.

- **Offline by default:** every saved article is downloaded to the device (text and images, IndexedDB) as soon as the server finishes saving it, 3 at a time, through `/api/content/{id}` on the app's own origin (no Storage CORS setup needed, works in the APK). The app asks the browser to keep this storage. "Read on site" items can't be stored in full: they open the site in the app's viewer or browser view and need a connection.

- **Reading list:** search (titles, outlets, links, highlights and notes), To read / Finished / Archived views, Archive or Delete per item, progress bar with minutes left, and Markdown export of the list with highlights.
- **Reader:** resumes where you left off (progress is saved as you scroll), "min left" in the top bar, a progress line, Read aloud (Web Speech, paragraph by paragraph, with pause and 1× / 1.25× / 1.5× / 0.85× speed), and Share.
- **Highlights and notes:** select text in an article, then tap Highlight or Add note. Tap a highlight to edit its note or remove it. They're listed at the end of the article with "Copy as Markdown". Stored on `users/{uid}/saved/{id}.highlights`.
- **Offline saving:** links pasted or shared while offline are kept on the device (IndexedDB `outbox`) and sent when the connection returns.

### Share to the app from Android
Install the app from Chrome first (menu → Add to Home screen / Install app); only installed web apps appear in Android's share sheet. Then Share → Read Man from any app. The link opens `/share`, is saved, and you land on the Reading list.

## Develop locally

```sh
npm run emulators            # auth, firestore, functions, tasks, hosting (in one terminal)
VITE_USE_EMULATORS=true npm run dev   # web on :5173 (in another)
npm test                     # functions unit tests
npm run typecheck
```

With emulators, set `OWNER_UID` in `functions/.env` to the emulator user's UID
(the private screen shows it) and run `npm run configure -- --owner <uid>`.
