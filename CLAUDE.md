# Morning Read — project brief for Claude Code

A personal morning news app to build a daily reading habit. Single user (Karthik), installable PWA (iPhone, Android, Mac, web), backed by a **new, dedicated Firebase project**.

## What it does
1. **Onboarding / Preferences** — political leaning (Left, Lean Left, Center, Lean Right, Right), topics (World, Politics, AI & Tech, Science, Business, Health, Space, Sports, Culture, Long reads), delivery time (default 6:30 AM PT), picks per day (3/5/7, default 5), **Challenge my view**: Off / 1 / 2 articles a day (default 2).
2. **Morning edition** — every morning a scheduled job scans news sources and stores 5 picks + 1–2 "Outside your bubble" picks from the *opposite* lean (Center → one from each side). Picked for quality, not outrage. Each card: topic, outlet, bias chip, title, dek, read time, "why picked", Save button. Paywalled articles are labelled and can't be saved.
3. **Reading list** — Save from a pick, **paste a link**, or **share from another app**. On save, backend fetches the page, extracts clean text + images, stores it; the client downloads it for **offline** reading.
4. **Reader** — light/dark mode (follows system, manual toggle), text size A−/A+, serif body, "Mark as finished".
5. **Habit** — daily goal (3 reads), streak counter, push notification when the edition is ready.

Paywalls: detect and label; never bypass. Saved copies are private to the user; never republish.

## Stack
| Layer | Choice |
|---|---|
| Client | React + Vite + TypeScript PWA (vite-plugin-pwa / Workbox), Firebase Hosting |
| Offline | Service worker + IndexedDB (idb) for saved article bodies/images; Firestore offline persistence for prefs + today's edition |
| Theme | CSS variables; `prefers-color-scheme` + manual toggle persisted in prefs |
| Auth | Firebase Auth, Google sign-in; lock to the owner's UID in security rules |
| Backend | Cloud Functions for Firebase v2 (TypeScript, Node 22) |
| Schedule | `onSchedule("30 5 * * *", { timeZone: "America/Los_Angeles" })` |
| Fan-out | Cloud Tasks (`onTaskDispatched`) for per-feed / per-article fetches |
| Data | Firestore |
| Files | Cloud Storage (`articles/{articleId}/content.html`, images) |
| Extraction | `@mozilla/readability` + `jsdom` |
| Feeds | `rss-parser`; Hacker News API; GDELT DOC API (keyless) |
| Ranking | Tiered funnel (see "Ranking & cost control"): rules → embeddings → Claude Haiku (`claude-haiku-5-5`) on a small shortlist only. Key in Secret Manager as `ANTHROPIC_API_KEY` |
| Embeddings | `@huggingface/transformers` running `Xenova/all-MiniLM-L6-v2` inside the function (free, no API); swap to Vertex AI embeddings if cold starts hurt |
| Push | Firebase Cloud Messaging |

Avoid NewsAPI.org (free plan is dev-only, 24h delay).

## Firestore model
```
users/{uid}                      prefs: leaning, topics[], deliverAt, picksPerDay, challenge(0|1|2), theme, textSize
users/{uid}/editions/{yyyy-mm-dd} picks: [articleId], challenge: [articleId], createdAt
users/{uid}/saved/{articleId}    savedAt, source: "pick"|"link"|"share", status: "pending"|"ready"|"paywalled"|"failed", readAt?
users/{uid}/stats/streak         current, best, lastReadDate
articles/{articleId}             url, canonicalUrl, title, dek, outlet, outletDomain, bias, topic, publishedAt,
                                 minutes, paywalled, clusterId, storagePath?, imagePaths[]
outlets/{domain}                 name, bias (Left..Right), feeds[], paywall: none|metered|hard
candidates/{yyyy-mm-dd}/items/*  raw collected items (TTL 7 days)
```
`articleId` = sha1(canonical URL).

## Morning pipeline (scheduled function)
1. Load `outlets` → enqueue one Cloud Task per feed (+ HN, GDELT queries for the user's topics).
2. Each task parses the feed, normalises URLs, writes candidates (last 24h only).
3. Aggregator: dedupe by canonical URL; cluster same-story items (title similarity / embeddings later).
4. Rank through the funnel below. Keep top N, max 2 per outlet, max 2 per cluster.
5. **Challenge pass**: from candidates whose outlet bias is on the opposite side of the user's leaning, pick the best-quality `challenge` count (prefer explainers/op-eds with arguments; exclude low-factual outlets). Same funnel, separate shortlist of ~10.

## Ranking & cost control
Goal: Claude sees ~30 short items a day, not hundreds.
1. **Rules (free)** — drop items older than 24h, duplicates, paywalled-hard outlets, blocked keywords; cap per outlet. ~500 → ~200.
2. **Embeddings (free)** — embed title + dek once per article (store vector on `articles/{id}.embedding`, never recompute). Interest profile = mean of topic seed phrases + embeddings of saved/finished articles (recent ones weighted higher). Cosine similarity → keep top 30 (+10 opposite-lean for the challenge pass). Store the profile vector on `users/{uid}` and update it incrementally on each save/finish.
3. **Claude Haiku (paid, small)** — ONE call per morning with the 40-item shortlist (title, dek, outlet, bias only — never full text). Ask for compact JSON `[{id, q:0-10 quality, why:"≤12 words"}]`, `max_tokens` ~1500. Final score = 0.6·similarity + 0.4·quality.
   - Use prompt caching for the fixed system prompt + user profile block.
   - Cache results per articleId; never re-score an article.
   - Morning run isn't latency-sensitive: use the Message Batches API (discounted) if it fits the schedule window.
   - Fallback: if the call fails or the monthly budget flag is hit, ship the embedding-only ranking.
4. **Budget guard** — log input/output tokens per run to `stats/llm/{yyyy-mm}`; skip step 3 above a monthly cap (default $5).

Expected: ~1 Haiku call/day, a few thousand tokens → well under $1/month.
6. Write `editions/{date}`; send FCM push at `deliverAt`.

## Save flow
`POST /api/save {url}` (HTTPS function, auth required) — also used by paste-link, share target, iOS Shortcut, Mac bookmarklet.
1. Create `saved/{id}` status `pending`.
2. Fetch HTML (realistic UA, 10s timeout). Paywall check: JSON-LD `isAccessibleForFree: false`, outlet `paywall: hard`, or extracted text < ~800 chars → `paywalled`.
3. Readability → sanitize (DOMPurify via jsdom) → download images → Cloud Storage → status `ready`.
4. Client listens to `saved` and caches `ready` bodies + images into IndexedDB.

## Sharing into the app
- Android/Chrome: `share_target` in the web manifest → `/share?url=…&text=…` → calls `/api/save`.
- iPhone: PWAs can't be share targets. Provide an iOS Shortcut ("Save to Morning Read") that POSTs the URL to `/api/save` with a per-user token. (Later option: Capacitor share extension.)
- Mac: bookmarklet. Everywhere: paste-a-link box on the Reading list screen.

## Screens (match the design prototype)
Phone-first, 390px wide. Bottom nav: Today · Reading list · Preferences. Fonts: Inter (UI), Newsreader (headlines + article body).
Light: bg `#FAFAF7`, surface `#FFFFFF`, text `#1A1A1A`, muted `#5C6066`, border `#E4E2DC`, accent `#2F55C8`.
Dark: bg `#121316`, surface `#1C1D21`, text `#E9E7E2`, muted `#A9ACB3`, border `#2E3036`, accent `#8EA9FF`.
Bias chips: left side blue (`#2F55C8` / dark `#8EA9FF`), center muted, right side orange (`#A8430B` / dark `#FFA470`). "Outside your bubble" cards use a dashed accent border. Tap targets ≥ 44px.

## Repo layout
```
/web        React PWA
/functions  Cloud Functions (schedule, tasks, api)
/shared     types (Article, Prefs, Edition)
/seed       outlets.json (domain, name, bias, feeds, paywall)
firebase.json, firestore.rules, storage.rules, .firebaserc
```

## Build plan
1. **Week 1 – Feed**: scaffold, Auth, prefs onboarding, outlets seed, collector + scheduled job (no LLM yet: recency + topic match), Today screen.
2. **Week 2 – Save**: `/api/save`, Readability, Storage, Reading list, paste link.
3. **Week 3 – Offline + reader**: service worker, IndexedDB, reader, dark/light, text size, share target, iOS Shortcut.
4. **Week 4 – Smarts**: embeddings + interest profile, Haiku shortlist scoring with budget guard, challenge pass, streaks, FCM push.

## Guardrails
- Security rules: everything under `users/{uid}` readable/writable only by that uid; `articles`/`outlets` read-only for the owner, write only from functions.
- Budget alert on the project; cap function max instances (e.g. 5).
- Respect robots.txt and rate-limit per domain; never bypass paywalls.
- Bias ratings: outlet-level table in `/seed/outlets.json`; confirm licensing before importing third-party ratings (e.g. AllSides).
