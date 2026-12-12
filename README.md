# Reelist

A personal movie watchlist for Indian and English films. It replaces Read Man and runs on the same Firebase project (`read-man`), URL (https://read-man.web.app) and Android package (`app.web.readman`).

- **Search any movie** through TMDB, live as you type, with filters for Indian languages (Hindi, Telugu, Tamil, Malayalam, Kannada…) and English.
- **Discover shelves:** trending, popular and new Indian releases, Hollywood, coming soon, top rated, and every genre.
- **Watchlist sorted by genre:** each movie goes on a shelf for its main genre (Animation and Documentary win over story genres), and you can move it to another genre or your own shelf. There are "To watch" and "Watched" views, language filters, sorting and your own 1–5 stars.
- **Is it good?** Each movie shows its IMDb, Rotten Tomatoes, Metacritic and TMDB scores plus a verdict (Must watch / Worth watching / Mixed / Probably skip) with the reasons behind it. When critics and audiences disagree, the verdict says so. Many Indian films have no RT or Metacritic score, so audience scores carry them, and the verdict notes that.
- **Where to watch** in your chosen country (India, US, …), plus the trailer, cast and "if you like this" picks.
- Installable PWA that works offline from the Firestore cache. Back closes the movie sheet, which matters on Android.

## Stack

- `web/`: React 19 + Vite + TypeScript PWA (Workbox service worker caches TMDB posters).
- `functions/`: one HTTPS function, `api` (Node 22, us-west1), served at `/api/**` by Hosting. It checks your Firebase ID token and then calls TMDB and OMDb, so neither key ever reaches the browser.
- Firestore `users/{uid}/watchlist/{tmdbId}`. Rules allow only the owner UID.
- No movie database of its own: search and details are live API calls. Only the movies you save are stored.

## One-time setup

1. **TMDB token** (free): create an account at themoviedb.org, then go to Settings → API → request an API key. Copy the **API Read Access Token** (the long one).
2. **OMDb key** (free, 1,000 requests a day): get one at https://www.omdbapi.com/apikey.aspx. It supplies the IMDb, Rotten Tomatoes and Metacritic scores. Without it the app still works, but verdicts use TMDB scores only.
3. Store both in Secret Manager. Each command prompts for the value:
   ```bash
   firebase functions:secrets:set TMDB_READ_TOKEN
   firebase functions:secrets:set OMDB_API_KEY
   ```
4. Lock the app to your account. This writes the UID into `firestore.rules` and `functions/.env`:
   ```bash
   npm run configure -- --owner <your-firebase-auth-uid>
   ```
5. Deploy. Firebase will offer to delete Read Man's old functions (`morningCollect`, `buildEdition`, …). Say yes.
   ```bash
   npm run install:all && npm run deploy
   ```

Read Man's old Firestore collections and Storage files are not deleted; the new rules just block access to them. Delete them from the Firebase console if you want the space back.

## Development

```bash
npm run mock        # UI with fake data: no keys, no Firebase (http://localhost:5173)
npm test            # functions + web unit tests
npm run typecheck
```

To use real data locally, put `TMDB_READ_TOKEN=…` and `OMDB_API_KEY=…` in `functions/.secret.local`, then run `npm run emulators` and, in another terminal, `VITE_USE_EMULATORS=true npm run dev`.

## Android app

The Android app is a Trusted Web Activity wrapper in `~/projects/apps/read-man-android`. It loads https://read-man.web.app, so once you deploy, the installed app shows Reelist straight away. To change the launcher name, icon and colours, rebuild it with the same signing key (`twa-manifest.json` is already updated to v2.0.0; the old one is in `twa-manifest.readman-backup.json`):

```bash
cd ~/projects/apps/read-man-android && bubblewrap update && bubblewrap build
```

Hosting serves `/.well-known/assetlinks.json`. Don't add a dotfile ignore rule to `firebase.json`, or the app falls back to showing a browser URL bar.

## Credits

Movie data and images come from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB. Scores come from OMDb, and streaming availability from JustWatch via TMDB.
